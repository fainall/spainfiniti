<?php
/**
 * Webhook de WhatsApp Cloud API — Spa Infinity
 * GET: verificación del webhook en Meta.
 * POST: recibe mensajes, consulta al cerebro (bot-reply.php) y responde por WhatsApp.
 * Requiere api/bot-config.php con waToken, waPhoneId, waVerifyToken y waAppSecret.
 *
 * Seguridad: cada POST se comprueba contra la firma que manda Meta
 * (X-Hub-Signature-256, HMAC con el App Secret). Sin eso, cualquiera podía
 * enviar un JSON con el formato de Meta y hacer que el número del spa
 * escribiera a quien quisiera, y crear reservas a nombre de ese número.
 */

$cfgFile = __DIR__ . '/bot-config.php';
$cfg = file_exists($cfgFile) ? require $cfgFile : [];

function wa_enviar_texto($cfg, $to, $texto) {
    if (empty($cfg['waToken']) || empty($cfg['waPhoneId'])) return false;
    $ch = curl_init('https://graph.facebook.com/v23.0/' . $cfg['waPhoneId'] . '/messages');
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER=>true, CURLOPT_TIMEOUT=>15, CURLOPT_POST=>true,
        CURLOPT_HTTPHEADER=>['Authorization: Bearer '.$cfg['waToken'], 'Content-Type: application/json'],
        CURLOPT_POSTFIELDS=>json_encode(['messaging_product'=>'whatsapp','to'=>$to,'type'=>'text','text'=>['body'=>$texto]])]);
    $r = curl_exec($ch); $code = curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
    if ($code < 200 || $code >= 300) error_log('wa-webhook: envio fallo ' . $code . ' ' . substr((string)$r, 0, 300));
    if ($code < 200 || $code >= 300) return false;
    /* el identificador del mensaje, para reconocerlo si después WhatsApp avisa que no lo entregó */
    return (string)(json_decode((string)$r, true)['messages'][0]['id'] ?? '') ?: true;
}
function supa_escribir_cita($id, $estado) {
    require_once __DIR__ . '/supa-key.php';
    $ch = curl_init(supa_url() . '/rest/v1/appointments?id=eq.' . urlencode($id) . '&status=neq.cancelled');
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER=>true, CURLOPT_CUSTOMREQUEST=>'PATCH', CURLOPT_TIMEOUT=>10,
        CURLOPT_HTTPHEADER=>['apikey: '.supa_key(), 'Authorization: Bearer '.supa_key(), 'Content-Type: application/json'],
        CURLOPT_POSTFIELDS=>json_encode(['status'=>$estado])]);
    curl_exec($ch); curl_close($ch);
}

/* ── Verificación (Meta llama con GET al configurar el webhook) ── */
if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $mode = $_GET['hub_mode'] ?? ($_GET['hub.mode'] ?? '');
    $token = $_GET['hub_verify_token'] ?? ($_GET['hub.verify_token'] ?? '');
    $challenge = $_GET['hub_challenge'] ?? ($_GET['hub.challenge'] ?? '');
    if ($mode === 'subscribe' && $token !== '' && hash_equals((string)($cfg['waVerifyToken'] ?? ''), $token)) {
        header('Content-Type: text/plain'); echo $challenge; exit;
    }
    http_response_code(403); echo 'forbidden'; exit;
}
if ($_SERVER['REQUEST_METHOD'] !== 'POST') { http_response_code(405); exit('method'); }

/* ── Firma de Meta: sin App Secret configurado no se acepta nada ── */
$raw = file_get_contents('php://input');
$secret = (string)($cfg['waAppSecret'] ?? '');
if ($secret === '') {
    error_log('wa-webhook: falta waAppSecret en bot-config.php; se rechaza el mensaje');
    http_response_code(503); exit('not configured');
}
$firma = $_SERVER['HTTP_X_HUB_SIGNATURE_256'] ?? '';
if (!hash_equals('sha256=' . hash_hmac('sha256', $raw, $secret), $firma)) {
    http_response_code(403); exit('bad signature');
}

/* ── Luis respondio desde la app del celular: el asistente se calla en ese chat ──
   Con el numero en coexistencia, cada mensaje que el equipo envia desde la app
   WhatsApp Business llega aqui como "smb_message_echoes". */
require_once __DIR__ . '/wa-pausas.php';
$cambio = json_decode($raw, true)['entry'][0]['changes'][0] ?? [];
/* registro breve de lo que llega (sin textos de mensajes), para diagnosticar.
   Guarda las últimas 4.000 líneas (un par de días): con 300 duraba hora y media
   y no alcanzaba para revisar desde cuándo fallaban entregas (15-oct). */
(function($raw){
    $j = json_decode($raw, true);
    $lineas = [];
    foreach ((array)($j['entry'] ?? []) as $e) foreach ((array)($e['changes'] ?? []) as $ch) {
        $v = $ch['value'] ?? [];
        $ult = fn($t) => $t ? '…' . substr(preg_replace('/[^0-9]/', '', (string)$t), -4) : '-';
        $det = [];
        foreach ((array)($v['messages'] ?? []) as $m) $det[] = 'msg de ' . $ult($m['from'] ?? '') . ' tipo ' . ($m['type'] ?? '?');
        foreach ((array)($v['message_echoes'] ?? []) as $m) $det[] = 'eco a ' . $ult($m['to'] ?? '') . ' tipo ' . ($m['type'] ?? '?');
        foreach ((array)($v['statuses'] ?? []) as $m) $det[] = 'estado ' . ($m['status'] ?? '?') . ' a ' . $ult($m['recipient_id'] ?? '')
            . (!empty($m['errors'][0]) ? ' (' . ($m['errors'][0]['code'] ?? '?') . ' ' . substr((string)($m['errors'][0]['title'] ?? ''), 0, 80) . ')' : '');
        $lineas[] = date('Y-m-d H:i:s') . ' campo=' . ($ch['field'] ?? '?') . ' claves=' . implode(',', array_keys($v)) . ' ' . implode(' | ', $det);
    }
    $f = __DIR__ . '/bot-sessions/_eventos.log';
    $prev = is_file($f) ? array_slice(file($f, FILE_IGNORE_NEW_LINES), -4000) : [];
    @file_put_contents($f, implode("
", array_merge($prev, $lineas)) . "
");
})($raw);
/* WhatsApp avisa que un mensaje no se entregó: queda marcado en el chat del panel */
foreach ((array)($cambio['value']['statuses'] ?? []) as $st) {
    if (($st['status'] ?? '') !== 'failed') continue;
    $motivo = wa_motivo_falla($st['errors'][0] ?? []);
    wa_log_no_entregado((string)($st['recipient_id'] ?? ''), (string)($st['id'] ?? ''), $motivo);
    error_log('wa-webhook: no entregado a …' . substr((string)($st['recipient_id'] ?? ''), -4) . ': ' . $motivo);
}
if (($cambio['field'] ?? '') === 'smb_message_echoes') {
    $minutos = wa_control_leer()['pausaMin'];
    if ($minutos > 0) {
        foreach ((array)($cambio['value']['message_echoes'] ?? []) as $eco) {
            if (!empty($eco['to'])) wa_pausar($eco['to'], $minutos, 'Respondieron desde el celular');
        }
    }
    foreach ((array)($cambio['value']['message_echoes'] ?? []) as $eco) {
        if (empty($eco['to'])) continue;
        $txtEco = wa_texto_de($eco);
        $extraEco = ['id' => (string)($eco['id'] ?? '')];
        if (in_array(($eco['type'] ?? ''), ['image', 'audio', 'voice', 'sticker', 'document', 'video'], true)) {
            require_once __DIR__ . '/wa-media.php';
            $tipoEco = (string)$eco['type'];
            $bajEco = wa_media_bajar($cfg, (string)($eco[$tipoEco]['id'] ?? ''));
            if ($bajEco) {
                $arch = wa_media_guardar($eco['to'], (string)($eco[$tipoEco]['id'] ?? ''), $bajEco['bytes'], $bajEco['mime']);
                $extraEco['media'] = ['tipo' => $tipoEco, 'archivo' => $arch, 'mime' => explode(';', (string)$bajEco['mime'])[0]];
            }
        }
        wa_log($eco['to'], 'equipo', $txtEco, $extraEco);
        if (($eco['type'] ?? '') === 'text') {
            /* marcado como del equipo: Mariet lo veía como si lo hubiera dicho ella y
               no le daba prioridad (el 13-oct el equipo aclaró que no se usa anestesia
               inyectable y el 15-oct Mariet lo volvió a decir) */
            wa_contexto_agregar($eco['to'], 'assistant', '[Equipo] ' . $txtEco); wa_aprender($eco['to'], $txtEco, 'Celular');
            /* le contestaron directo: su consulta pendiente ya no se reenvía */
            require_once __DIR__ . '/wa-consultas.php';
            wa_consultas_cerrar_de_cliente($eco['to'], $txtEco);
        }
    }
    http_response_code(200); exit('ok');
}

/* ── ¿Está encendido el asistente? ──
   La casilla "Activo" del panel se guardaba pero no la miraba nadie: el bot
   habria seguido respondiendo aunque se apagara. Se consulta aqui, no en
   bot-reply.php, para que el simulador del panel siga sirviendo para probar
   aunque el asistente este apagado de cara a los clientes. */
require_once __DIR__ . '/supa-key.php';
$ch = curl_init(supa_url() . '/rest/v1/bot_config?select=active&id=eq.1');
curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER=>true, CURLOPT_TIMEOUT=>8,
    CURLOPT_HTTPHEADER=>['apikey: ' . supa_key(), 'Authorization: Bearer ' . supa_key()]]);
$cfgBot = json_decode(curl_exec($ch), true); curl_close($ch);
$encendido = is_array($cfgBot) && count($cfgBot) ? ($cfgBot[0]['active'] ?? false) : false;
/* apagado: no se contesta, salvo a los numeros de prueba (se revisa mas abajo, con el numero) */

/* ── Mensaje entrante ── */
$body = json_decode($raw, true);
$msg = $body['entry'][0]['changes'][0]['value']['messages'][0] ?? null;
if (!$msg) { echo 'ok'; exit; }

$from  = preg_replace('/\D/', '', (string)($msg['from'] ?? ''));
$text  = (string)($msg['text']['body'] ?? '');
$msgId = (string)($msg['id'] ?? '');
if ($from === '') { echo 'ok'; exit; }

/* el mismo mensaje no se procesa dos veces (Meta reintenta) */
$idsFile = __DIR__ . '/bot-sessions/_procesados.json';
@mkdir(dirname($idsFile), 0755, true);
$idsPrev = file_exists($idsFile) ? (json_decode(file_get_contents($idsFile), true) ?: []) : [];
if ($msgId !== '' && in_array($msgId, $idsPrev, true)) { echo 'ok'; exit; }
/* se marca antes de trabajar: bajar una foto y transcribir un audio toma unos
   segundos y Meta reintenta el mismo mensaje si tardamos */
if ($msgId !== '') { $idsPrev[] = $msgId; @file_put_contents($idsFile, json_encode(array_slice($idsPrev, -500))); }

/* ── Se le contesta a Meta YA y se sigue trabajando ──
   Meta espera unos 20 segundos y corta. El servidor es LiteSpeed, que no tiene
   fastcgi_finish_request sino litespeed_finish_request: la conexión quedaba
   abierta todo el rato y, al cortar Meta, el servidor mataba el proceso con la
   respuesta a medio hacer. El cliente se quedaba sin contestación (26-dic).
   Va antes de bajar fotos y transcribir audios, que también demoran. */
ignore_user_abort(true);
set_time_limit(180);
http_response_code(200);
echo 'ok';
if (function_exists('fastcgi_finish_request')) { fastcgi_finish_request(); }
elseif (function_exists('litespeed_finish_request')) { litespeed_finish_request(); }
else { @ob_end_flush(); @flush(); }

/* ── Fotos y audios: se convierten a texto ──
   Antes llegaban como "📷 Imagen" y Mariet no entendia nada. Ahora el audio se
   transcribe y la foto se describe, y el resto sigue igual que con un texto. */
$extraLog = ['id' => $msgId];
$tipoMsg = (string)($msg['type'] ?? '');
if (in_array($tipoMsg, ['image', 'audio', 'voice', 'sticker', 'document', 'video'], true)) {
    require_once __DIR__ . '/wa-media.php';
    $leido = wa_mensaje_a_texto($cfg, $from, $msg);
    if (is_array($leido) && trim((string)$leido['texto']) !== '') {
        $text = $leido['texto'];
        $extraLog = array_merge($extraLog, $leido['extra']);
    }
}

/* todo lo que escribe el cliente queda en su chat, se responda o no */
$nombrePerfil = (string)($body['entry'][0]['changes'][0]['value']['contacts'][0]['profile']['name'] ?? '');
$extraLog['nombre'] = $nombrePerfil;
wa_log($from, 'cliente', $text !== '' ? $text : wa_texto_de($msg), $extraLog);
/* ── Botones del recordatorio: Confirmo / Cancelar ──
   Se resuelven aqui mismo, sin depender de la IA: la cita cambia de estado en
   la agenda y el cliente recibe la respuesta. Si cancela, Mariet sigue la
   conversacion para ofrecerle otra hora. */
$botonTxt = '';
if (($msg['type'] ?? '') === 'button') $botonTxt = (string)($msg['button']['text'] ?? $msg['button']['payload'] ?? '');
if (($msg['type'] ?? '') === 'interactive') $botonTxt = (string)($msg['interactive']['button_reply']['title'] ?? '');
$botonClave = strtolower(trim(strtr($botonTxt, ['Á'=>'a','á'=>'a'])));
/* tambien si lo escribe (el recordatorio de texto de Mariet pide responder asi), dentro de 48 h */
if ($botonClave === '' && ($msg['type'] ?? '') === 'text') {
    $escrito = trim(preg_replace('/[^a-z ]/', '', strtolower(strtr($text, ['á'=>'a','é'=>'e','í'=>'i','ó'=>'o','ú'=>'u','Á'=>'a','É'=>'e']))));
    $recReciente = wa_recordatorio_de($from);
    if ($recReciente && $recReciente['t'] > time() - 48 * 3600) {
        if (in_array($escrito, ['confirmo', 'si confirmo', 'confirmado', 'confirmo mi hora', 'confirmo mi cita', 'si voy', 'confirmo asistencia'], true)) $botonClave = 'confirmo';
        if (in_array($escrito, ['cancelar', 'cancelo', 'quiero cancelar', 'no voy', 'anular'], true)) $botonClave = 'cancelar';
        /* "si", "ok", "dale" solo cuentan si es la respuesta inmediata al recordatorio */
        $previo = wa_chat_leer($from); array_pop($previo); $previo = end($previo);
        if ($botonClave === '' && $previo && !empty($previo['recordatorio'])
            && in_array($escrito, ['si', 'ok', 'dale', 'ya', 'perfecto', 'ahi estare', 'alli estare', 'si ahi estare', 'si gracias', 'vale'], true)) $botonClave = 'confirmo';
    }
}
if ($botonClave === 'confirmo' || $botonClave === 'cancelar') {
    $rec = wa_recordatorio_de($from, (string)($msg['context']['id'] ?? ''));
    if ($rec) {
        $confirma = $botonClave === 'confirmo';
        supa_escribir_cita($rec['appt'], $confirma ? 'confirmed' : 'cancelled');
        $respuesta = $confirma
            ? "¡Listo, confirmada! Te esperamos el {$rec['fecha']} a las {$rec['hora']} ✨"
            : "Listo, anulé tu hora de {$rec['servicio']} del {$rec['fecha']} a las {$rec['hora']}. ¿Quieres que te busque otro día y hora? 😊";
        wa_contexto_agregar($from, 'user', $confirma ? 'Confirmo mi cita' : 'Quiero cancelar mi cita');
        wa_contexto_agregar($from, 'assistant', $respuesta);
        if ($encendido || wa_es_prueba($from)) {
            $okEnvio = wa_enviar_texto($cfg, $from, $respuesta);
            wa_log($from, 'asistente', $respuesta, $okEnvio ? (is_string($okEnvio) ? ['id' => $okEnvio] : []) : ['error' => 'No se pudo enviar']);
        }
    }
    echo 'ok'; exit;
}
if ($text === '') { echo 'ok'; exit; }

/* ── ¿Es Luis respondiendo una duda que Mariet le preguntó? ──
   Si contesta ese mensaje (o si es la única consulta abierta), su respuesta le
   llega al cliente que estaba esperando y queda guardada para no volver a
   preguntar lo mismo. */
require_once __DIR__ . '/wa-consultas.php';
if (wa_es_equipo($cfg, $from)) {
    $i = wa_consulta_que_responde((string)($msg['context']['id'] ?? ''));
    if ($i !== null) {
        $c = wa_consulta_responder($i, $text);
        $paraCliente = "Ya lo confirmé con el equipo 😊\n\n" . trim($text);
        /* si el cliente escribió por Instagram, la respuesta vuelve por Instagram */
        $porIg = $c && strncmp((string)$c['cliente'], 'ig', 2) === 0;
        if ($porIg) require_once __DIR__ . '/ig-lib.php';
        $okCli = $c && ($porIg ? ig_enviar_texto($cfg, substr($c['cliente'], 2), $paraCliente) : wa_enviar_texto($cfg, $c['cliente'], $paraCliente));
        if ($c && $porIg) {
            ig_log(substr($c['cliente'], 2), 'asistente', $paraCliente, $okCli ? (is_string($okCli) ? ['id' => $okCli] : []) : ['error' => 'No se pudo enviar']);
            ig_contexto_agregar(substr($c['cliente'], 2), 'assistant', $paraCliente);
        } elseif ($c) {
            /* el mensaje de Luis ya quedó en su chat más arriba */
            wa_log($c['cliente'], 'asistente', $paraCliente, $okCli ? (is_string($okCli) ? ['id' => $okCli] : []) : ['error' => 'No se pudo enviar']);
            wa_contexto_agregar($c['cliente'], 'assistant', $paraCliente);
        }
        if ($c) {
            wa_enviar_texto($cfg, $from, $okCli
                ? '¡Gracias! Se lo pasé al cliente y me quedo con la respuesta para la próxima 🙌'
                : 'Gracias, la guardé, pero no pude escribirle al cliente (pasaron más de 24 horas desde su último mensaje). Habría que escribirle desde ' . ($porIg ? 'la app de Instagram.' : 'el celular.'));
        }
        echo 'ok'; exit;
    }
}

/* ── ¿Contesto con nota de voz? ──
   Mensaje por mensaje, como pidió Luis: solo si en ESTE mensaje pidió audio, o
   si lo que mandó fue una nota de voz (ahí se le responde en el mismo formato).
   Antes la preferencia quedaba pegada un día entero y el chat completo salía en
   audio, que es justo lo que no quería. */
require_once __DIR__ . '/wa-voz.php';
$esNotaDeVoz = in_array($tipoMsg, ['audio', 'voice'], true);
$conVoz = wa_voz_habilitada($cfg) && !wa_pide_texto($text) && ($esNotaDeVoz || wa_pide_audio($text));

if (!$encendido && !wa_es_prueba($from)) exit;

/* chat en pausa (alguien del equipo lo esta atendiendo): se guarda lo que escribio
   el cliente, para que el asistente tenga el contexto cuando vuelva, pero no responde */
if (wa_en_pausa($from)) {
    $dirP = __DIR__ . '/bot-sessions';
    @mkdir($dirP, 0755, true);
    $fileP = $dirP . '/' . $from . '.json';
    $histP = file_exists($fileP) ? (json_decode(file_get_contents($fileP), true) ?: []) : [];
    $histP[] = ['role' => 'user', 'content' => mb_substr($text, 0, 2000)];
    if (count($histP) > 16) $histP = array_slice($histP, -16);
    @file_put_contents($fileP, json_encode($histP, JSON_UNESCAPED_UNICODE));
    exit;
}

$dir = __DIR__ . '/bot-sessions';
@mkdir($dir, 0755, true);

/* (los mensajes repetidos ya se descartaron al recibirlos, y a Meta ya se le contestó) */

/* ── Sesión de conversación (archivo por número) ──
   El cliente muchas veces escribe en dos o tres mensajes seguidos ("A la 11" /
   "Estaría bien"). Antes cada mensaje se procesaba por separado y a la vez:
   cada uno leía la conversación sin el otro, y salían dos respuestas que se
   contradecían ("no hay a las 11" y "¿a las 11 o a las 15?") y encima una
   borraba a la otra de la memoria (pasó el 20/09). Ahora:
   1. el mensaje se anota en la conversación con candado;
   2. se esperan unos segundos: si llegó otro mensaje del mismo cliente, este
      proceso se retira y el último contesta todo junto;
   3. la respuesta se arma con candado, de a una por cliente. */
$file = $dir . '/' . $from . '.json';
$candado = @fopen($dir . '/' . $from . '.lock', 'c');
$leerHist = function () use ($file) {
    return file_exists($file) ? (json_decode((string)file_get_contents($file), true) ?: []) : [];
};
/* se avisa ANTES de esperar turno: si otro mensaje de este cliente se está
   respondiendo, ese proceso ve que llegó algo nuevo y descarta su respuesta */
@file_put_contents($dir . '/' . $from . '.ultimo', $msgId);
if ($candado) flock($candado, LOCK_EX);
$history = $leerHist();
$history[] = ['role' => 'user', 'content' => mb_substr($text, 0, 2000)];
if (count($history) > 16) $history = array_slice($history, -16);
@file_put_contents($file, json_encode($history, JSON_UNESCAPED_UNICODE));
@file_put_contents($dir . '/' . $from . '.ultimo', $msgId);
if ($candado) flock($candado, LOCK_UN);

sleep(7);   // la gente escribe en dos o tres mensajes, con 5 a 8 segundos entre uno y otro
if (trim((string)@file_get_contents($dir . '/' . $from . '.ultimo')) !== $msgId) exit;   // contesta el mensaje más nuevo

if ($candado) flock($candado, LOCK_EX);
$history = $leerHist();
/* si justo antes se contestó (otro proceso), ya no queda nada nuevo por responder */
if (!$history || (end($history)['role'] ?? '') !== 'user') { if ($candado) flock($candado, LOCK_UN); exit; }

/* ── Consultar al cerebro (con la clave interna que lo distingue de un extraño) ── */
$internalKey = hash('sha256', (string)($cfg['openaiKey'] ?? '') . '|spa-internal');
/* Se llama al cerebro dentro del mismo servidor (127.0.0.1), sin salir a internet
   y volver a entrar por QUIC.cloud: el 02-oct QUIC.cloud empezó a cortar estas
   peticiones con error 520 y Mariet contestaba "no pude procesar tu mensaje".
   Si la llamada local fallara, se intenta una vez por la dirección pública. */
$preguntarAlCerebro = function ($local) use ($internalKey, $history, $from, $conVoz, $nombrePerfil) {
    $ch = curl_init('https://spainfinity.cl/api/bot-reply.php');
    $op = [CURLOPT_RETURNTRANSFER=>true, CURLOPT_TIMEOUT=>45, CURLOPT_POST=>true,
        CURLOPT_HTTPHEADER=>['Content-Type: application/json', 'X-Internal-Key: ' . $internalKey],
        CURLOPT_POSTFIELDS=>json_encode(['messages'=>$history, 'phone'=>$from, 'voz'=>$conVoz, 'perfil'=>$nombrePerfil])];
    if ($local) $op[CURLOPT_RESOLVE] = ['spainfinity.cl:443:127.0.0.1'];
    curl_setopt_array($ch, $op);
    $r = curl_exec($ch); $code = curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
    $j = json_decode((string)$r, true);
    if (!is_array($j) || !isset($j['reply'])) error_log('wa-webhook: cerebro ' . ($local ? 'local' : 'público') . " respondió HTTP $code");
    return is_array($j) && isset($j['reply']) ? $j : null;
};
$brain = $preguntarAlCerebro(true) ?? $preguntarAlCerebro(false);
$reply = $brain['reply'] ?? 'Disculpa, no pude procesar tu mensaje. Escríbenos y te ayudamos 🙏';
/* mientras se pensaba la respuesta el cliente escribió otra cosa: esta respuesta
   ya quedó vieja y el proceso del mensaje nuevo contesta todo junto */
if (trim((string)@file_get_contents($dir . '/' . $from . '.ultimo')) !== $msgId) exit;

$history[] = ['role' => 'assistant', 'content' => $reply];
@file_put_contents($file, json_encode($history, JSON_UNESCAPED_UNICODE));

/* ── Enviar respuesta por WhatsApp ── */
/* mientras la IA pensaba (unos segundos) alguien del equipo pudo responder: no se pisa */
if (wa_en_pausa($from)) {
    /* la respuesta de la IA no se envio: se saca de su memoria, releyendo el archivo
       porque la respuesta del equipo pudo agregarse mientras tanto */
    $actual = json_decode((string)@file_get_contents($file), true) ?: [];
    foreach (array_reverse(array_keys($actual)) as $i) {
        if (($actual[$i]['role'] ?? '') === 'assistant' && ($actual[$i]['content'] ?? '') === $reply) { array_splice($actual, $i, 1); break; }
    }
    @file_put_contents($file, json_encode(array_values($actual), JSON_UNESCAPED_UNICODE));
    exit;
}
if ($conVoz) {
    $voz = wa_voz_generar($cfg, $reply);
    if ($voz && wa_enviar_audio($cfg, $from, $voz['bytes'], $voz['mime'])) {
        require_once __DIR__ . '/wa-media.php';
        $arch = wa_media_guardar($from, 'voz' . time(), $voz['bytes'], $voz['mime']);
        wa_log($from, 'asistente', $reply, ['media' => ['tipo'=>'audio', 'archivo'=>$arch, 'mime'=>$voz['mime']], 'voz' => $voz['voz']]);
        /* si la respuesta era larga, el audio va cortado: el texto completo también se manda */
        if (mb_strlen(wa_voz_texto_limpio($reply)) > WA_VOZ_MAX) wa_enviar_texto($cfg, $from, $reply);
        exit;
    }
    error_log('wa-webhook: no se pudo mandar la voz; se responde por texto');
}
if (!empty($cfg['waToken']) && !empty($cfg['waPhoneId'])) {
    $url = 'https://graph.facebook.com/v20.0/' . $cfg['waPhoneId'] . '/messages';
    $ch = curl_init($url);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER=>true, CURLOPT_TIMEOUT=>15, CURLOPT_POST=>true,
        CURLOPT_HTTPHEADER=>['Authorization: Bearer '.$cfg['waToken'], 'Content-Type: application/json'],
        CURLOPT_POSTFIELDS=>json_encode(['messaging_product'=>'whatsapp','to'=>$from,'type'=>'text','text'=>['body'=>$reply]])]);
    $resEnvio = curl_exec($ch); $codEnvio = curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
    if ($codEnvio < 200 || $codEnvio >= 300) error_log('wa-webhook: envio fallo ' . $codEnvio . ' ' . substr((string)$resEnvio, 0, 300));
    $idEnvio = (string)(json_decode((string)$resEnvio, true)['messages'][0]['id'] ?? '');
    wa_log($from, 'asistente', $reply, ($codEnvio >= 200 && $codEnvio < 300) ? ($idEnvio !== '' ? ['id' => $idEnvio] : []) : ['error' => 'No se pudo enviar (' . $codEnvio . ')']);
}
