<?php
/**
 * Conectar la cuenta de Instagram del spa — Spa Infinity
 *
 * Luis abre un enlace (lo genera "php ig-token.php enlace" en el servidor),
 * inicia sesión en Instagram desde su celular y toca "Permitir". Instagram lo
 * devuelve aquí con un código; este archivo lo cambia por un token de larga
 * duración (60 días, se renueva con el cron), lo guarda en
 * bot-sessions/_ig_token.json y activa los avisos de mensajes.
 *
 * Solo funciona con el enlace generado en el servidor (parámetro state de un
 * solo uso, vence en 48 horas): nadie más puede conectar otra cuenta.
 */
date_default_timezone_set('America/Santiago');
header('Content-Type: text/html; charset=UTF-8');
header('Cache-Control: no-store');
$cfg = require __DIR__ . '/bot-config.php';
require_once __DIR__ . '/ig-lib.php';

function pagina($titulo, $texto, $ok) {
    $color = $ok ? '#2e7d32' : '#b3261e';
    echo '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
       . '<meta name="robots" content="noindex"><title>Spa Infinity · Instagram</title></head>'
       . '<body style="font-family:system-ui,sans-serif;max-width:480px;margin:60px auto;padding:0 20px;text-align:center;color:#222">'
       . '<div style="font-size:48px">' . ($ok ? '✅' : '⚠️') . '</div>'
       . '<h1 style="font-size:22px;color:' . $color . '">' . htmlspecialchars($titulo) . '</h1>'
       . '<p style="font-size:16px;line-height:1.5">' . $texto . '</p></body></html>';
    exit;
}
function ig_post_form($url, $campos) {
    $ch = curl_init($url);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 20, CURLOPT_POST => true, CURLOPT_POSTFIELDS => $campos]);
    $r = json_decode((string)curl_exec($ch), true); $code = curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
    return [$code, is_array($r) ? $r : []];
}
function ig_get($url) {
    $ch = curl_init($url);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 20]);
    $r = json_decode((string)curl_exec($ch), true); $code = curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
    return [$code, is_array($r) ? $r : []];
}

if (!empty($_GET['error'])) pagina('No se conectó', 'Se canceló el permiso en Instagram. Si fue sin querer, vuelve a abrir el enlace que te mandaron.', false);

/* el enlace tiene que ser el que se generó en el servidor, y se usa una vez */
$state = (string)($_GET['state'] ?? '');
$estado = ig_json_leer('_ig_estado.json');
if ($state === '' || empty($estado['state']) || !hash_equals((string)$estado['state'], $state) || ($estado['vence'] ?? 0) < time())
    pagina('Enlace vencido', 'Este enlace ya no sirve. Pide uno nuevo.', false);

$code = preg_replace('/#_$/', '', (string)($_GET['code'] ?? ''));
$appId = (string)($cfg['igAppId'] ?? ''); $secreto = (string)($cfg['igAppSecret'] ?? '');
if ($code === '' || $appId === '' || $secreto === '') pagina('Falta configuración', 'Avísale a Camilo: falta la configuración de Instagram en el servidor.', false);

/* 1) código → token corto */
[$c1, $r1] = ig_post_form('https://api.instagram.com/oauth/access_token', [
    'client_id' => $appId, 'client_secret' => $secreto, 'grant_type' => 'authorization_code',
    'redirect_uri' => 'https://spainfinity.cl/api/ig-conectar.php', 'code' => $code]);
$corto = (string)($r1['access_token'] ?? ($r1['data'][0]['access_token'] ?? ''));
if ($c1 !== 200 || $corto === '') {
    error_log('ig-conectar: codigo ' . $c1 . ' ' . json_encode($r1['error_message'] ?? ($r1['error'] ?? '')));
    pagina('No se pudo conectar', 'Instagram no aceptó el permiso. Vuelve a abrir el enlace e inténtalo otra vez.', false);
}
$permisos = $r1['permissions'] ?? ($r1['data'][0]['permissions'] ?? '');

/* 2) token corto → token de 60 días */
[$c2, $r2] = ig_get('https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=' . rawurlencode($secreto) . '&access_token=' . rawurlencode($corto));
$largo = (string)($r2['access_token'] ?? '');
if ($c2 !== 200 || $largo === '') {
    error_log('ig-conectar: token largo ' . $c2 . ' ' . json_encode($r2['error'] ?? ''));
    pagina('No se pudo conectar', 'Instagram dio el permiso pero no entregó el acceso. Avísale a Camilo.', false);
}
ig_json_cambiar('_ig_token.json', fn($j) => ['token' => $largo, 't' => time(), 'vence' => time() + (int)($r2['expires_in'] ?? 0),
                                             'permisos' => $permisos]);
ig_json_cambiar('_ig_estado.json', fn($j) => []);   // el enlace ya se usó

/* 3) qué cuenta quedó conectada, y activar los avisos de mensajes */
[$c3, $yo] = ig_api($cfg, 'GET', 'me?fields=user_id,username');
[$c4, $sus] = ig_api($cfg, 'POST', 'me/subscribed_apps?subscribed_fields=messages');
ig_json_cambiar('_ig_token.json', function ($j) use ($yo, $c4, $sus) {
    $j['cuenta'] = (string)($yo['user_id'] ?? ''); $j['usuario'] = (string)($yo['username'] ?? '');
    $j['suscrito'] = $c4 === 200 && !empty($sus['success']);
    return $j;
});
$usuario = (string)($yo['username'] ?? '');
pagina('¡Instagram conectado!', 'La cuenta ' . ($usuario !== '' ? '<b>@' . htmlspecialchars($usuario) . '</b> ' : '')
    . 'quedó conectada con Mariet.' . ($c4 === 200 ? '' : '<br><br><small>Falta activar los avisos de mensajes; Camilo lo termina.</small>')
    . '<br><br>Ya puedes cerrar esta página.', true);
