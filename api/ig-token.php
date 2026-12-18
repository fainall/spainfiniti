<?php
/**
 * Conexión de Instagram — Spa Infinity (solo por consola, en el servidor)
 *
 *   php ig-token.php enlace      genera el enlace para que Luis conecte la cuenta
 *                                desde su celular (vence en 48 horas, un solo uso)
 *   php ig-token.php revisar     muestra la cuenta conectada y si el token sirve
 *   php ig-token.php suscribir   activa los avisos de mensajes para la cuenta
 *   php ig-token.php renovar     renueva el token (inicio de sesión con Instagram:
 *                                dura 60 días; se renueva solo con un cron semanal)
 *
 * El token renovado se guarda en bot-sessions/_ig_token.json (cerrado a la web)
 * y manda sobre igToken de bot-config.php. Nunca se imprime el token.
 */
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
date_default_timezone_set('America/Santiago');
$cfg = require __DIR__ . '/bot-config.php';
require_once __DIR__ . '/ig-lib.php';

$accion = $argv[1] ?? 'revisar';
$esIg = ig_host($cfg) === 'graph.instagram.com';

if ($accion === 'enlace') {
    if (empty($cfg['igAppId'])) { echo "Falta igAppId en bot-config.php\n"; exit(1); }
    $state = bin2hex(random_bytes(16));
    ig_json_cambiar('_ig_estado.json', fn($j) => ['state' => $state, 'vence' => time() + 48 * 3600]);
    echo 'https://www.instagram.com/oauth/authorize?force_reauth=true&client_id=' . rawurlencode($cfg['igAppId'])
       . '&redirect_uri=' . rawurlencode('https://spainfinity.cl/api/ig-conectar.php') . '&response_type=code'
       . '&scope=' . rawurlencode('instagram_business_basic,instagram_business_manage_messages') . '&state=' . $state . "\n";
    exit;
}

$token = ig_token($cfg);
if ($token === '') { echo "Falta igToken en bot-config.php\n"; exit(1); }
echo 'Host: ' . ig_host($cfg) . ' · token de ' . strlen($token) . " caracteres\n";

if ($accion === 'revisar') {
    [$code, $r] = ig_api($cfg, 'GET', $esIg ? 'me?fields=user_id,username,name,account_type' : 'me?fields=id,name,instagram_business_account{id,username}');
    echo "HTTP $code\n";
    if ($code === 200) {
        foreach ($r as $k => $v) echo "  $k: " . (is_array($v) ? json_encode($v) : $v) . "\n";
    } else echo '  error: ' . ($r['error']['message'] ?? 'desconocido') . "\n";
    [$code2, $r2] = ig_api($cfg, 'GET', 'me/subscribed_apps');
    echo "Avisos suscritos (HTTP $code2): " . json_encode($r2['data'] ?? ($r2['error']['message'] ?? $r2)) . "\n";
    $f = IG_DIR . '/_ig_token.json';
    if (is_file($f)) { $j = json_decode((string)file_get_contents($f), true); echo 'Token renovado el ' . date('Y-m-d H:i', (int)($j['t'] ?? 0)) . ', vence ' . date('Y-m-d', (int)($j['vence'] ?? 0)) . "\n"; }
    exit;
}

if ($accion === 'suscribir') {
    [$code, $r] = ig_api($cfg, 'POST', 'me/subscribed_apps?subscribed_fields=' . ($esIg ? 'messages' : 'messages,messaging_postbacks'));
    echo "HTTP $code " . json_encode($r) . "\n";
    exit($code === 200 ? 0 : 1);
}

if ($accion === 'renovar') {
    if (!$esIg) { echo "Con página de Facebook el token no vence: no hace falta renovar\n"; exit; }
    $ch = curl_init('https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=' . rawurlencode($token));
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 20]);
    $r = json_decode((string)curl_exec($ch), true); $code = curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
    if ($code !== 200 || empty($r['access_token'])) {
        error_log('ig-token: no se pudo renovar ' . $code . ' ' . ($r['error']['message'] ?? ''));
        echo "No se pudo renovar (HTTP $code): " . ($r['error']['message'] ?? '') . "\n"; exit(1);
    }
    ig_json_cambiar('_ig_token.json', fn($j) => ['token' => $r['access_token'], 't' => time(), 'vence' => time() + (int)($r['expires_in'] ?? 0)]);
    echo 'Renovado; vence el ' . date('Y-m-d', time() + (int)($r['expires_in'] ?? 0)) . "\n";
    exit;
}
echo "Uso: php ig-token.php revisar|suscribir|renovar\n";
