<?php
/**
 * Instagram para Mariet — Spa Infinity (pedido de Luis, 17-dic)
 *
 * Funciones comunes de los mensajes directos de Instagram: enviar, guardar el
 * chat, pausar cuando responde el equipo y recordar el celular que dio cada
 * cliente. El cerebro (bot-reply.php) es el mismo de WhatsApp.
 *
 * Diferencias con WhatsApp que importan:
 * - Instagram no entrega el teléfono: cada cliente es un número interno de
 *   Instagram (IGSID). Mariet le pide el celular antes de agendar y aquí se
 *   recuerda para las próximas veces.
 * - Un mensaje de Instagram admite hasta 1.000 caracteres: los largos se
 *   mandan en partes.
 * - Lo que el equipo responde desde la app de Instagram llega como "eco"
 *   (is_echo). Lo que manda Mariet también llega como eco: se reconoce por su
 *   identificador para no confundirlo con una respuesta del equipo.
 *
 * Configuración en api/bot-config.php:
 *   igToken      token de la cuenta de Instagram (o de la página de Facebook)
 *   igHost       'graph.instagram.com' (inicio de sesión con Instagram, por defecto)
 *                o 'graph.facebook.com' (cuenta conectada a una página de Facebook)
 *   igAppSecret  clave secreta de la app de Instagram (firma de los avisos);
 *                si falta se usa waAppSecret
 *   igVerifyToken  palabra para verificar el webhook (si falta, waVerifyToken)
 *   igActivo     true cuando Meta aprobó el permiso y Mariet atiende a todos;
 *                mientras sea false solo responde a las cuentas de igPruebas
 *   igPruebas    lista de identificadores de Instagram de prueba
 *
 * Todo lo que se guarda vive en api/bot-sessions (cerrado a la web).
 */
require_once __DIR__ . '/wa-pausas.php';

const IG_DIR = __DIR__ . '/bot-sessions';
const IG_MAX_TEXTO = 950;      // Instagram corta en 1.000; se deja margen

/* el identificador de Instagram solo tiene dígitos */
function ig_id($id) { return preg_replace('/\D/', '', (string)$id); }

function ig_host($cfg) {
    $h = (string)($cfg['igHost'] ?? '');
    return $h === 'graph.facebook.com' ? 'graph.facebook.com' : 'graph.instagram.com';
}

/* el token renovado (ig-token.php) manda sobre el de la configuración */
function ig_token($cfg) {
    $f = IG_DIR . '/_ig_token.json';
    $j = is_file($f) ? json_decode((string)file_get_contents($f), true) : null;
    if (is_array($j) && !empty($j['token'])) return (string)$j['token'];
    return (string)($cfg['igToken'] ?? '');
}

/* lectura y escritura de un JSON chico con candado */
function ig_json_leer($nombre) {
    $f = IG_DIR . '/' . $nombre;
    $j = is_file($f) ? json_decode((string)file_get_contents($f), true) : null;
    return is_array($j) ? $j : [];
}
function ig_json_cambiar($nombre, callable $cambio) {
    @mkdir(IG_DIR, 0755, true);
    $fp = @fopen(IG_DIR . '/' . $nombre, 'c+');
    if (!$fp) return;
    flock($fp, LOCK_EX);
    $j = json_decode((string)stream_get_contents($fp), true);
    $j = $cambio(is_array($j) ? $j : []);
    ftruncate($fp, 0); rewind($fp);
    fwrite($fp, json_encode($j, JSON_UNESCAPED_UNICODE));
    flock($fp, LOCK_UN); fclose($fp);
}

/* ── Llamada a la API de Meta ── */
function ig_api($cfg, $metodo, $ruta, $cuerpo = null) {
    $token = ig_token($cfg);
    if ($token === '') return [0, ['error' => ['message' => 'falta igToken']]];
    $url = 'https://' . ig_host($cfg) . '/v23.0/' . ltrim($ruta, '/');
    $ch = curl_init($url);
    $op = [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 20, CURLOPT_CUSTOMREQUEST => $metodo,
           CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $token, 'Content-Type: application/json']];
    if ($cuerpo !== null) $op[CURLOPT_POSTFIELDS] = json_encode($cuerpo, JSON_UNESCAPED_UNICODE);
    curl_setopt_array($ch, $op);
    $r = curl_exec($ch); $code = curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
    return [$code, json_decode((string)$r, true)];
}

/* parte un texto largo en trozos que Instagram acepte, cortando en párrafos,
   líneas o frases antes que en medio de una palabra */
function ig_partir($texto, $max = IG_MAX_TEXTO) {
    $texto = trim((string)$texto);
    $partes = [];
    while (mb_strlen($texto) > $max) {
        $trozo = mb_substr($texto, 0, $max);
        $corte = 0;
        foreach (["\n\n", "\n", '. ', ' '] as $sep) {
            $p = mb_strrpos($trozo, $sep);
            if ($p !== false && $p > $max * 0.4) { $corte = $p + mb_strlen($sep); break; }
        }
        if (!$corte) $corte = $max;
        $partes[] = trim(mb_substr($texto, 0, $corte));
        $texto = trim(mb_substr($texto, $corte));
    }
    if ($texto !== '') $partes[] = $texto;
    return $partes;
}

/* Envía un texto. Devuelve el identificador del último mensaje o false. */
function ig_enviar_texto($cfg, $igsid, $texto) {
    $igsid = ig_id($igsid);
    if ($igsid === '' || trim((string)$texto) === '') return false;
    $ultimo = false;
    foreach (ig_partir($texto) as $parte) {
        [$code, $r] = ig_api($cfg, 'POST', 'me/messages', ['recipient' => ['id' => $igsid], 'message' => ['text' => $parte]]);
        if ($code < 200 || $code >= 300) {
            error_log('ig: envio fallo ' . $code . ' ' . substr(json_encode($r['error'] ?? $r), 0, 300));
            return false;
        }
        $mid = (string)($r['message_id'] ?? '');
        ig_anotar_enviado($igsid, $mid, $parte);
        $ultimo = $mid !== '' ? $mid : true;
    }
    return $ultimo;
}

/* lo que manda Mariet vuelve como eco: se anota para reconocerlo */
function ig_anotar_enviado($igsid, $mid, $texto) {
    ig_json_cambiar('_ig_enviados.json', function ($l) use ($igsid, $mid, $texto) {
        $l[] = ['t' => time(), 'a' => $igsid, 'mid' => $mid, 'h' => md5(trim((string)$texto))];
        return array_slice(array_values(array_filter($l, fn($e) => ($e['t'] ?? 0) > time() - 86400)), -400);
    });
}
function ig_es_eco_propio($igsid, $mid, $texto) {
    $h = md5(trim((string)$texto));
    foreach (ig_json_leer('_ig_enviados.json') as $e) {
        if ($mid !== '' && ($e['mid'] ?? '') === $mid) return true;
        /* el eco puede llegar antes de que se anote el identificador: mismo texto, mismo cliente, recién enviado */
        if (($e['a'] ?? '') === $igsid && ($e['h'] ?? '') === $h && ($e['t'] ?? 0) > time() - 180) return true;
    }
    return false;
}

/* ── Chat de cada cliente (para revisar después; mismo formato que WhatsApp) ── */
function ig_chat_archivo($igsid) { return IG_DIR . '/chat-ig-' . ig_id($igsid) . '.json'; }
function ig_log($igsid, $quien, $texto, $extra = []) {
    if (ig_id($igsid) === '') return;
    ig_json_cambiar(basename(ig_chat_archivo($igsid)), function ($l) use ($quien, $texto, $extra) {
        $l[] = array_merge(['t' => time(), 'quien' => $quien, 'texto' => mb_substr((string)$texto, 0, 4000)], $extra);
        return array_slice($l, -400);
    });
}

/* memoria de la conversación para la IA (últimos 16 mensajes) */
function ig_contexto_archivo($igsid) { return IG_DIR . '/ig-' . ig_id($igsid) . '.json'; }
function ig_contexto_agregar($igsid, $rol, $texto) {
    ig_json_cambiar(basename(ig_contexto_archivo($igsid)), function ($h) use ($rol, $texto) {
        $h[] = ['role' => $rol, 'content' => mb_substr((string)$texto, 0, 2000)];
        return array_slice($h, -16);
    });
}

/* ── Pausa: alguien del equipo respondió desde la app de Instagram ── */
function ig_pausar($igsid, $minutos, $motivo) {
    $igsid = ig_id($igsid);
    if ($igsid === '') return;
    ig_json_cambiar('_ig_control.json', function ($c) use ($igsid, $minutos, $motivo) {
        $c['pausas'] = array_filter((array)($c['pausas'] ?? []), fn($p) => ($p['hasta'] ?? 0) === 0 || ($p['hasta'] ?? 0) > time());
        $c['pausas'][$igsid] = ['hasta' => $minutos > 0 ? time() + $minutos * 60 : 0, 'motivo' => $motivo, 'desde' => time()];
        return $c;
    });
}
function ig_en_pausa($igsid) {
    $p = ig_json_leer('_ig_control.json')['pausas'][ig_id($igsid)] ?? null;
    if (!$p) return false;
    return ($p['hasta'] ?? 0) === 0 || $p['hasta'] > time();
}

/* ¿responde a esta cuenta? Todas cuando igActivo; si no, solo las de prueba */
function ig_es_prueba($cfg, $igsid) {
    return in_array(ig_id($igsid), array_map('ig_id', (array)($cfg['igPruebas'] ?? [])), true);
}
function ig_puede_responder($cfg, $igsid) {
    return !empty($cfg['igActivo']) || ig_es_prueba($cfg, $igsid);
}

/* ── El celular que dio cada cliente por Instagram ── */
function ig_telefono_de($igsid) {
    return (string)(ig_json_leer('_ig_telefonos.json')[ig_id($igsid)]['tel'] ?? '');
}
function ig_telefono_guardar($igsid, $tel) {
    $igsid = ig_id($igsid); $tel = preg_replace('/\D/', '', (string)$tel);
    if ($igsid === '' || $tel === '') return;
    ig_json_cambiar('_ig_telefonos.json', function ($m) use ($igsid, $tel) {
        $m[$igsid] = ['tel' => $tel, 't' => time()];
        return $m;
    });
}

/* ── Nombre y usuario del perfil (se guarda un día) ── */
function ig_perfil($cfg, $igsid) {
    $igsid = ig_id($igsid);
    if ($igsid === '') return [];
    $cache = ig_json_leer('_ig_perfiles.json');
    if (!empty($cache[$igsid]) && ($cache[$igsid]['t'] ?? 0) > time() - 86400) return $cache[$igsid];
    [$code, $r] = ig_api($cfg, 'GET', $igsid . '?fields=name,username');
    $p = ['t' => time(), 'nombre' => (string)($r['name'] ?? ''), 'usuario' => (string)($r['username'] ?? '')];
    if ($code < 200 || $code >= 300) $p['t'] = time() - 86400 + 3600;   // si falla, se reintenta en una hora
    ig_json_cambiar('_ig_perfiles.json', function ($c) use ($igsid, $p) {
        $c[$igsid] = $p;
        return count($c) > 2000 ? array_slice($c, -2000, null, true) : $c;
    });
    return $p;
}

/* ── Fotos y audios: se pasan a texto con lo mismo que usa WhatsApp ── */
function ig_bajar($url, $max = 15 * 1024 * 1024) {
    if (!preg_match('#^https://#', (string)$url)) return null;
    $ch = curl_init($url);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 30, CURLOPT_FOLLOWLOCATION => true, CURLOPT_MAXREDIRS => 3,
        CURLOPT_PROTOCOLS => CURLPROTO_HTTPS, CURLOPT_REDIR_PROTOCOLS => CURLPROTO_HTTPS]);
    $b = curl_exec($ch); $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $mime = (string)curl_getinfo($ch, CURLINFO_CONTENT_TYPE); curl_close($ch);
    if ($code !== 200 || !is_string($b) || $b === '' || strlen($b) > $max) return null;
    return ['bytes' => $b, 'mime' => $mime];
}

/* Texto que entiende Mariet a partir de un mensaje de Instagram (texto,
   foto, audio, publicación compartida o respuesta a una historia). */
function ig_mensaje_a_texto($cfg, $m) {
    $texto = trim((string)($m['text'] ?? ''));
    $extra = [];
    foreach ((array)($m['attachments'] ?? []) as $a) {
        $tipo = (string)($a['type'] ?? '');
        $url = (string)($a['payload']['url'] ?? '');
        if ($tipo === 'audio' && $url !== '') {
            require_once __DIR__ . '/wa-media.php';
            $b = ig_bajar($url);
            $t = $b ? wa_audio_texto($cfg, $b['bytes'], $b['mime'] ?: 'audio/mp4') : '';
            $texto = trim($texto . "\n" . ($t !== '' ? '[Nota de voz del cliente, transcrita] ' . $t : '[El cliente mandó una nota de voz que no se pudo escuchar]'));
            $extra['media'] = 'audio';
        } elseif ($tipo === 'image' && $url !== '') {
            require_once __DIR__ . '/wa-media.php';
            $b = ig_bajar($url);
            $d = $b ? wa_imagen_texto($cfg, $b['bytes'], $b['mime'] ?: 'image/jpeg') : '';
            $texto = trim($texto . "\n" . ($d !== '' ? '[Foto que mandó el cliente, descrita] ' . $d : '[El cliente mandó una foto]'));
            $extra['media'] = 'imagen';
        } elseif ($tipo === 'video') {
            $texto = trim($texto . "\n[El cliente mandó un video]");
        } elseif (in_array($tipo, ['share', 'ig_reel', 'reel', 'ig_post'], true)) {
            $texto = trim($texto . "\n[El cliente compartió una publicación de Instagram]");
        } elseif ($tipo === 'story_mention') {
            $texto = trim($texto . "\n[El cliente mencionó al spa en su historia]");
        } elseif ($tipo !== '') {
            $texto = trim($texto . "\n[El cliente mandó un archivo (" . $tipo . ")]");
        }
    }
    if (!empty($m['reply_to']['story'])) $texto = '[Responde a una historia del spa] ' . $texto;
    return ['texto' => $texto, 'extra' => $extra];
}
