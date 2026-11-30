<?php
// Linked devices share their ★ (assets/js/sync.js). Public on purpose (see .htaccess), no personal data:
// a "link" is a random id with the merged star list; a device joins a link with a 6-digit code another
// linked device shows (valid 10 minutes, one use).
// The device sends only its changes since it last heard from the server ({"<session id>": 1 or 0}); the server
// gives them its own time (device clocks are not trusted) and answers with the whole list
// {"<session id>": [1 or 0, server time of the last change]}.
// Data: data/<app>/sync.json  {links: {id: {s: stars, t: last used, d: {device id: last seen}}}, codes: {code: {l, e, j}}, fails: {ip: [n, since]}}
//
// POST JSON {app, act, ...}:
// Every call but status also sends "device" (a random id of the device, only for counting the link's devices);
// answers with the link carry "devices" (how many are in it).
//   code   {link?, changes}   -> {ok, link, code, exp, stars}   (new link when the device has none / an unknown one)
//   status {code}           -> {ok, joined}                   (the code was used by another device)
//   join   {code, changes, prev?}   (prev: the link the device was in before - it leaves that one)    -> {ok, link, stars} | {ok:false, error: "code" | "busy"}
//   sync   {link, changes}    -> {ok, stars} | {ok:false, error: "link"}
//   leave  {link}             -> {ok}   this device leaves; a link left with one device is removed

header('Content-Type: application/json');
header('Cache-Control: no-store');

function out($a, $code = 200) {
    http_response_code($code);
    exit(json_encode($a));
}
if ($_SERVER['REQUEST_METHOD'] !== 'POST') out(array('ok' => false), 405);

$in = json_decode(file_get_contents('php://input', false, null, 0, 30000), true);
$app = isset($in['app']) && is_string($in['app']) ? $in['app'] : '';
$act = isset($in['act']) && is_string($in['act']) ? $in['act'] : '';
if (!preg_match('/^limmud\d{4}[a-z0-9_-]*\z/', $app) || !is_dir(__DIR__ . '/' . $app)
    || !in_array($act, array('code', 'status', 'join', 'sync', 'leave'), true)) {
    out(array('ok' => false), 400);
}

// changes from the device: only sane session ids, value 1 / 0; stamped with the server's time
function clean_changes($s, $now) {
    $r = array();
    if (!is_array($s)) return $r;
    foreach ($s as $id => $v) {
        if (count($r) >= 500) break;
        if (!preg_match('/^\d{1,6}\z/', (string)$id) || !is_scalar($v)) continue;
        $r[(string)$id] = array($v ? 1 : 0, $now);
    }
    return $r;
}
function merge_stars($a, $b) {
    foreach ($b as $id => $v) $a[$id] = $v;   // changes are newer than anything stored
    return $a;
}
function rnd($n, $chars) {
    $s = '';
    for ($i = 0; $i < $n; $i++) $s .= $chars[random_int(0, strlen($chars) - 1)];
    return $s;
}

@mkdir(__DIR__ . '/data/' . $app, 0755);
$file = __DIR__ . '/data/' . $app . '/sync.json';
$lock = fopen($file . '.lock', 'c');
if (!$lock) out(array('ok' => false), 500);
flock($lock, LOCK_EX);
function fail_unlock($lock, $code) {
    flock($lock, LOCK_UN);
    fclose($lock);
    out(array('ok' => false), $code);
}

$raw = file_exists($file) ? file_get_contents($file) : '';
$data = array();
if ($raw !== '' && $raw !== false) {
    $data = json_decode($raw, true);
    if (!is_array($data)) {
        $bak = file_exists($file . '.bak') ? json_decode(file_get_contents($file . '.bak'), true) : null;
        if (!is_array($bak)) fail_unlock($lock, 500);
        $data = $bak;
    }
}
foreach (array('links', 'codes', 'fails') as $k) {
    if (!isset($data[$k]) || !is_array($data[$k])) $data[$k] = array();
}
$now = time();
$ms = (int)round(microtime(true) * 1000);
foreach ($data['links'] as $l => $v) {            // links nobody used for 120 days
    if ($v['t'] < $now - 120 * 86400) { unset($data['links'][$l]); continue; }
    if (isset($v['d'])) {                         // devices not seen for 30 days (site data cleared, app removed)
        foreach ($v['d'] as $dv => $t) if ($t < $now - 30 * 86400) unset($data['links'][$l]['d'][$dv]);
    }
    if (isset($v['x'])) {
        foreach ($v['x'] as $dv => $t) if ($t < $now - 86400) unset($data['links'][$l]['x'][$dv]);
    }
}
foreach ($data['codes'] as $c => $v) {            // expired codes (kept 1 hour more for "status")
    if ($v['e'] < $now - 3600) unset($data['codes'][$c]);
}
foreach ($data['fails'] as $ip => $v) {
    if ($v[1] < $now - 3600) unset($data['fails'][$ip]);
}

$ip = isset($_SERVER['REMOTE_ADDR']) ? $_SERVER['REMOTE_ADDR'] : '';
$stars = clean_changes(isset($in['changes']) ? $in['changes'] : null, $ms);
$link = isset($in['link']) && is_string($in['link']) && preg_match('/^[a-z0-9]{24}\z/', $in['link']) ? $in['link'] : '';
$code = isset($in['code']) && is_string($in['code']) && preg_match('/^\d{6}\z/', $in['code']) ? $in['code'] : '';
$device = isset($in['device']) && is_string($in['device']) && preg_match('/^[a-z0-9]{20}\z/', $in['device']) ? $in['device'] : '';
$res = array('ok' => true);
$changed = true;
// this device is (still) in the link
function seen(&$data, $link, $device, $now) {
    if (!isset($data['links'][$link]['d']) || !is_array($data['links'][$link]['d'])) $data['links'][$link]['d'] = array();
    if ($device) $data['links'][$link]['d'][$device] = $now;
    return count($data['links'][$link]['d']);
}
// the device leaves the link; a link left with one device (and no code still waiting for a device) is removed
function leave_link(&$data, $link, $device, $now) {
    if (!$device || !isset($data['links'][$link]['d'][$device])) return;
    unset($data['links'][$link]['d'][$device]);
    $data['links'][$link]['x'][$device] = $now;   // left: a late request of it does not bring it back
    if (count($data['links'][$link]['d']) > 1) return;
    foreach ($data['codes'] as $c) {
        if ($c['l'] === $link && !$c['j'] && $c['e'] >= $now) return;
    }
    unset($data['links'][$link]);
}
function left($data, $link, $device, $now) {
    return isset($data['links'][$link]['x'][$device]) && $data['links'][$link]['x'][$device] > $now - 86400;
}

// per address and hour: 20 new codes, 30 wrong codes (a whole venue may share one address)
function too_many($data, $ip, $i, $max) {
    return isset($data['fails'][$ip][$i]) && $data['fails'][$ip][$i] >= $max;
}
function count_ip(&$data, $ip, $i, $now) {
    $f = isset($data['fails'][$ip]) ? $data['fails'][$ip] : array(0, $now, 0);
    if (!isset($f[2])) $f[2] = 0;
    $f[$i]++;
    $data['fails'][$ip] = $f;
}

if ($act === 'code') {
    if (too_many($data, $ip, 2, 20)) fail_unlock($lock, 429);
    count_ip($data, $ip, 2, $now);
    if (!$link || !isset($data['links'][$link])) {
        if (count($data['links']) >= 20000) fail_unlock($lock, 429);
        do { $link = rnd(24, 'abcdefghijklmnopqrstuvwxyz0123456789'); } while (isset($data['links'][$link]));
        $data['links'][$link] = array('s' => array(), 't' => $now);
    }
    if (count($data['codes']) >= 5000) fail_unlock($lock, 429);
    do { $code = rnd(6, '0123456789'); } while (isset($data['codes'][$code]));
    if (isset($data['links'][$link]['x'][$device])) unset($data['links'][$link]['x'][$device]);
    $data['links'][$link]['s'] = merge_stars($data['links'][$link]['s'], $stars);
    $data['links'][$link]['t'] = $now;
    $data['codes'][$code] = array('l' => $link, 'e' => $now + 600, 'j' => false);
    $res += array('link' => $link, 'code' => $code, 'exp' => 600, 'stars' => (object)$data['links'][$link]['s'],
                  'devices' => seen($data, $link, $device, $now));
} elseif ($act === 'status') {
    $changed = false;
    $res['joined'] = $code && isset($data['codes'][$code]) && $data['codes'][$code]['j'];
} elseif ($act === 'join') {
    if (too_many($data, $ip, 0, 30)) {   // guessing codes
        $res = array('ok' => false, 'error' => 'busy');
        $changed = false;
    } elseif (!$code || !isset($data['codes'][$code]) || $data['codes'][$code]['j'] || $data['codes'][$code]['e'] < $now
              || !isset($data['links'][$data['codes'][$code]['l']])) {
        count_ip($data, $ip, 0, $now);
        $res = array('ok' => false, 'error' => 'code');
    } else {
        $link = $data['codes'][$code]['l'];
        $data['codes'][$code]['j'] = true;
        $prev = isset($in['prev']) && is_string($in['prev']) ? $in['prev'] : '';
        if ($prev && $prev !== $link && isset($data['links'][$prev])) leave_link($data, $prev, $device, $now);
        if (isset($data['links'][$link]['x'][$device])) unset($data['links'][$link]['x'][$device]);   // back in
        $data['links'][$link]['s'] = merge_stars($data['links'][$link]['s'], $stars);
        $data['links'][$link]['t'] = $now;
        $res += array('link' => $link, 'stars' => (object)$data['links'][$link]['s'],
                      'devices' => seen($data, $link, $device, $now));
    }
} elseif ($act === 'leave') {
    if ($link && isset($data['links'][$link]) && $device && isset($data['links'][$link]['d'][$device])) {
        leave_link($data, $link, $device, $now);
    } else {
        $changed = false;
    }
} else {   // sync
    if (!$link || !isset($data['links'][$link]) || ($device && left($data, $link, $device, $now))) {
        $res = array('ok' => false, 'error' => 'link');
        $changed = false;
    } else {
        $before = $data['links'][$link]['s'];
        $data['links'][$link]['s'] = merge_stars($before, $stars);
        // write when something changed, or this device is new here / was last seen over an hour ago
        $known = $device && isset($data['links'][$link]['d'][$device]) && $data['links'][$link]['d'][$device] > $now - 3600;
        $changed = $data['links'][$link]['s'] != $before || $now - $data['links'][$link]['t'] > 6 * 3600 || ($device && !$known);
        if ($changed) $data['links'][$link]['t'] = $now;
        $n = $changed ? seen($data, $link, $device, $now) : (isset($data['links'][$link]['d']) ? count($data['links'][$link]['d']) : 0);
        $res += array('stars' => (object)$data['links'][$link]['s'], 'devices' => $n);
    }
}

if ($changed) {
    $tmp = $file . '.tmp';
    $json = json_encode($data);
    if (file_put_contents($tmp, $json) !== strlen($json)) {
        @unlink($tmp);
        fail_unlock($lock, 500);
    }
    if (is_array(json_decode($raw, true))) @copy($file, $file . '.bak');
    if (!rename($tmp, $file)) {
        @unlink($tmp);
        fail_unlock($lock, 500);
    }
}
flock($lock, LOCK_UN);
fclose($lock);
out($res);
