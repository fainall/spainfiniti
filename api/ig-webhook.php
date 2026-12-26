<?php
/**
 * Webhook de Instagram (mensajes directos) — Spa Infinity
 * GET: verificación del webhook en Meta.
 * POST: recibe mensajes, consulta al cerebro (bot-reply.php, el mismo de
 * WhatsApp) y responde por Instagram. Ver api/ig-lib.php.
 *
 * Seguridad: cada aviso se comprueba con la firma de Meta (X-Hub-Signature-256).
 */
date_default_timezone_set('America/Santiago');
$cfgFile = __DIR__ . '/bot-config.php';
$cfg = file_exists($cfgFile) ? require $cfgFile : [];
require_once __DIR__ . '/ig-lib.php';

/* ── Verificación (Meta llama con GET al configurar el webhook) ── */
if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $mode = $_GET['hub_mode'] ?? ($_GET['hub.mode'] ?? '');
    $token = $_GET['hub_verify_token'] ?? ($_GET['hub.verify_token'] ?? '');
    $challenge = $_GET['hub_challenge'] ?? ($_GET['hub.challenge'] ?? '');
    $esperado = (string)($cfg['igVerifyToken'] ?? ($cfg['waVerifyToken'] ?? ''));
    if ($mode === 'subscribe' && $token !== '' && $esperado !== '' && hash_equals($esperado, $token)) {
        header('Content-Type: text/plain'); echo $challenge; exit;
    }
    http_response_code(403); echo 'forbidden'; exit;
}
if ($_SERVER['REQUEST_METHOD'] !== 'POST') { http_response_code(405); exit('method'); }

/* ── Firma de Meta ──
   Con el inicio de sesión de Instagram la firma usa la clave de la app de
   Instagram (igAppSecret); con una página de Facebook, la de la app (waAppSecret). */
$raw = file_get_contents('php://input');
$firma = (string)($_SERVER['HTTP_X_HUB_SIGNATURE_256'] ?? '');
$valida = false;
foreach (array_filter([(string)($cfg['igAppSecret'] ?? ''), (string)($cfg['waAppSecret'] ?? '')]) as $secreto) {
    if (hash_equals('sha256=' . hash_hmac('sha256', $raw, $secreto), $firma)) { $valida = true; break; }
}
if (!$valida) {
    if (empty($cfg['igAppSecret']) && empty($cfg['waAppSecret'])) { error_log('ig-webhook: falta igAppSecret'); http_response_code(503); exit('not configured'); }
    http_response_code(403); exit('bad signature');
}

$body = json_decode($raw, true);
if (!is_array($body) || !in_array(($body['object'] ?? ''), ['instagram', 'page'], true)) { echo 'ok'; exit; }

/* registro breve de lo que llega (sin textos), para diagnosticar y para saber
   el identificador de las cuentas de prueba */
(function ($body) {
    $lineas = [];
    foreach ((array)($body['entry'] ?? []) as $e) foreach ((array)($e['messaging'] ?? []) as $ev) {
        $m = $ev['message'] ?? null;
        $que = $m ? (!empty($m['is_echo']) ? 'eco' : 'msg') : implode(',', array_diff(array_keys($ev), ['sender', 'recipient', 'timestamp']));
        $adj = $m ? implode(',', array_map(fn($a) => (string)($a['type'] ?? '?'), (array)($m['attachments'] ?? []))) : '';
        $lineas[] = date('Y-m-d H:i:s') . ' cuenta=' . ($e['id'] ?? '?') . ' de=' . ($ev['sender']['id'] ?? '?') . ' a=' . ($ev['recipient']['id'] ?? '?')
            . ' ' . $que . ($adj !== '' ? ' adjuntos=' . $adj : '');
    }
    if (!$lineas) return;
    $f = IG_DIR . '/_ig_eventos.log';
    @mkdir(IG_DIR, 0755, true);
    $prev = is_file($f) ? array_slice(file($f, FILE_IGNORE_NEW_LINES), -3000) : [];
    @file_put_contents($f, implode("\n", array_merge($prev, $lineas)) . "\n");
})($body);

/* ── Se ordenan los eventos: ecos (respuestas del equipo) y mensajes de clientes ── */
$entrante = null;    // el mensaje de cliente a contestar (Meta manda uno por aviso)
foreach ((array)($body['entry'] ?? []) as $e) {
    $cuenta = ig_id($e['id'] ?? '');
    foreach ((array)($e['messaging'] ?? []) as $ev) {
        $m = $ev['message'] ?? null;
        if (!is_array($m) || !empty($m['is_deleted']) || !empty($m['is_unsupported'])) continue;
        $de = ig_id($ev['sender']['id'] ?? ''); $a = ig_id($ev['recipient']['id'] ?? '');
        $mid = (string)($m['mid'] ?? '');
        $esEco = !empty($m['is_echo']) || ($cuenta !== '' && $de === $cuenta);
        if ($esEco) {
            /* lo que mandó Mariet vuelve como eco: no es una respuesta del equipo */
            $txtEco = trim((string)($m['text'] ?? ''));
            if (ig_es_eco_propio($a, $mid, $txtEco)) continue;
            /* alguien del equipo respondió desde la app de Instagram: Mariet se calla en ese chat */
            $minutos = wa_control_leer()['pausaMin'];
            if ($minutos > 0) ig_pausar($a, $minutos, 'Respondieron desde Instagram');
            $leidoEco = ig_mensaje_a_texto([], ['text' => $txtEco, 'attachments' => $m['attachments'] ?? []]);
            ig_log($a, 'equipo', $leidoEco['texto'] !== '' ? $leidoEco['texto'] : '[mensaje]', ['id' => $mid]);
            if ($txtEco !== '') {
                ig_contexto_agregar($a, 'assistant', '[Equipo] ' . $txtEco);
                wa_aprender('ig' . $a, $txtEco, 'Instagram');
                /* le contestaron directo: su consulta pendiente ya no se reenvía */
                require_once __DIR__ . '/wa-consultas.php';
                wa_consultas_cerrar_de_cliente('ig' . $a, $txtEco);
            }
            continue;
        }
        if ($de === '' || $entrante) continue;
        $entrante = ['de' => $de, 'm' => $m, 'mid' => $mid];
    }
}
if (!$entrante) { echo 'ok'; exit; }
$from = $entrante['de']; $msg = $entrante['m']; $msgId = $entrante['mid'];

/* el mismo mensaje no se procesa dos veces (Meta reintenta) */
if ($msgId !== '') {
    $repetido = false;
    ig_json_cambiar('_ig_procesados.json', function ($l) use ($msgId, &$repetido) {
        if (in_array($msgId, $l, true)) { $repetido = true; return $l; }
        $l[] = $msgId;
        return array_slice($l, -500);
    });
    if ($repetido) { echo 'ok'; exit; }
}

/* ── ¿Está encendido el asistente? (la misma casilla "Activo" del panel) ── */
require_once __DIR__ . '/supa-key.php';
$ch = curl_init(supa_url() . '/rest/v1/bot_config?select=active&id=eq.1');
curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 8,
    CURLOPT_HTTPHEADER => ['apikey: ' . supa_key(), 'Authorization: Bearer ' . supa_key()]]);
$cfgBot = json_decode((string)curl_exec($ch), true); curl_close($ch);
$encendido = is_array($cfgBot) && count($cfgBot) ? !empty($cfgBot[0]['active']) : false;
$responde = ig_puede_responder($cfg, $from) && ($encendido || ig_es_prueba($cfg, $from));

/* Se contesta ya a Meta y se sigue trabajando: transcribir un audio o mirar
   una foto toma unos segundos y Meta reintenta si tardamos */
http_response_code(200);
echo 'ok';
if (function_exists('fastcgi_finish_request')) { fastcgi_finish_request(); }
elseif (function_exists('litespeed_finish_request')) { litespeed_finish_request(); }
else { @ob_end_flush(); @flush(); }
ignore_user_abort(true);
set_time_limit(120);

$leido = ig_mensaje_a_texto($responde ? $cfg : [], $msg);   // sin responder no se gasta en transcribir
$text = trim($leido['texto']);
$perfil = $responde ? ig_perfil($cfg, $from) : [];
ig_log($from, 'cliente', $text !== '' ? $text : '[mensaje]', array_merge(['id' => $msgId], $leido['extra'],
    !empty($perfil['usuario']) ? ['usuario' => $perfil['usuario']] : [], !empty($perfil['nombre']) ? ['nombre' => $perfil['nombre']] : []));
if ($text === '' || !$responde) exit;

/* chat en pausa (alguien del equipo lo está atendiendo): se guarda para el contexto, sin responder */
if (ig_en_pausa($from)) { ig_contexto_agregar($from, 'user', $text); exit; }

/* ── Conversación: igual que en WhatsApp, se espera unos segundos por si el
   cliente escribe en varios mensajes, y responde el último ── */
$dir = IG_DIR;
$clave = 'ig-' . $from;
$file = ig_contexto_archivo($from);
$candado = @fopen($dir . '/' . $clave . '.lock', 'c');
$leerHist = function () use ($file) {
    return file_exists($file) ? (json_decode((string)file_get_contents($file), true) ?: []) : [];
};
@file_put_contents($dir . '/' . $clave . '.ultimo', $msgId);
if ($candado) flock($candado, LOCK_EX);
$history = $leerHist();
$history[] = ['role' => 'user', 'content' => mb_substr($text, 0, 2000)];
if (count($history) > 16) $history = array_slice($history, -16);
@file_put_contents($file, json_encode($history, JSON_UNESCAPED_UNICODE));
@file_put_contents($dir . '/' . $clave . '.ultimo', $msgId);
if ($candado) flock($candado, LOCK_UN);

sleep(7);
if (trim((string)@file_get_contents($dir . '/' . $clave . '.ultimo')) !== $msgId) exit;

if ($candado) flock($candado, LOCK_EX);
$history = $leerHist();
if (!$history || (end($history)['role'] ?? '') !== 'user') { if ($candado) flock($candado, LOCK_UN); exit; }

/* ── Consultar al cerebro, el mismo de WhatsApp, avisándole que es Instagram ── */
$internalKey = hash('sha256', (string)($cfg['openaiKey'] ?? '') . '|spa-internal');
$payload = ['messages' => $history, 'canal' => 'instagram', 'ig_id' => $from, 'phone' => ig_telefono_de($from),
            'perfil' => (string)($perfil['nombre'] ?? ''), 'ig_usuario' => (string)($perfil['usuario'] ?? ''), 'voz' => false];
$preguntarAlCerebro = function ($local) use ($internalKey, $payload) {
    $ch = curl_init('https://spainfinity.cl/api/bot-reply.php');
    $op = [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 45, CURLOPT_POST => true,
        CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'X-Internal-Key: ' . $internalKey],
        CURLOPT_POSTFIELDS => json_encode($payload, JSON_UNESCAPED_UNICODE)];
    if ($local) $op[CURLOPT_RESOLVE] = ['spainfinity.cl:443:127.0.0.1'];
    curl_setopt_array($ch, $op);
    $r = curl_exec($ch); $code = curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
    $j = json_decode((string)$r, true);
    if (!is_array($j) || !isset($j['reply'])) error_log('ig-webhook: cerebro ' . ($local ? 'local' : 'público') . " respondió HTTP $code");
    return is_array($j) && isset($j['reply']) ? $j : null;
};
$brain = $preguntarAlCerebro(true) ?? $preguntarAlCerebro(false);
$reply = $brain['reply'] ?? 'Disculpa, no pude procesar tu mensaje. Escríbenos y te ayudamos 🙏';
/* el celular que dio el cliente queda guardado para las próximas veces */
if (!empty($brain['telefono'])) ig_telefono_guardar($from, $brain['telefono']);
if (trim((string)@file_get_contents($dir . '/' . $clave . '.ultimo')) !== $msgId) { if ($candado) flock($candado, LOCK_UN); exit; }

$history[] = ['role' => 'assistant', 'content' => $reply];
@file_put_contents($file, json_encode(array_slice($history, -16), JSON_UNESCAPED_UNICODE));
if ($candado) flock($candado, LOCK_UN);

/* mientras la IA pensaba alguien del equipo pudo responder: no se pisa */
if (ig_en_pausa($from)) {
    $actual = $leerHist();
    foreach (array_reverse(array_keys($actual)) as $i) {
        if (($actual[$i]['role'] ?? '') === 'assistant' && ($actual[$i]['content'] ?? '') === $reply) { array_splice($actual, $i, 1); break; }
    }
    @file_put_contents($file, json_encode(array_values($actual), JSON_UNESCAPED_UNICODE));
    exit;
}

$ok = ig_enviar_texto($cfg, $from, $reply);
ig_log($from, 'asistente', $reply, $ok ? (is_string($ok) ? ['id' => $ok] : []) : ['error' => 'No se pudo enviar']);
