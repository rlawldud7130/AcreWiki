<?php
session_name('acer_alliance_roster');
session_set_cookie_params([
    'lifetime' => 0,
    'path' => '/pages/alliance-roster/',
    'secure' => true,
    'httponly' => true,
    'samesite' => 'Strict',
]);
session_start();

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('X-Content-Type-Options: nosniff');

function respond($payload, $status = 200) {
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

if (empty($_SESSION['roster_authenticated'])) {
    respond(['ok' => false, 'error' => 'Authentication required.'], 401);
}

$dataFile = dirname(__DIR__)
    . DIRECTORY_SEPARATOR . 'guides'
    . DIRECTORY_SEPARATOR . 'data'
    . DIRECTORY_SEPARATOR . 'alliance_roster.php';
$dataPrefix = "<?php http_response_code(404); exit; ?>\n";

function truncate_text($value, $length) {
    $value = trim((string)$value);
    return function_exists('mb_substr') ? mb_substr($value, 0, $length, 'UTF-8') : substr($value, 0, $length);
}

function normalize_member($member) {
    return [
        'name' => truncate_text($member['name'] ?? '', 40),
        'uid' => truncate_text($member['uid'] ?? '', 64),
    ];
}

function normalize_members($members) {
    $normalized = [];
    $members = is_array($members) ? $members : [];
    for ($index = 0; $index < 40; $index++) {
        $normalized[] = normalize_member($members[$index] ?? []);
    }
    return $normalized;
}

function decode_items($raw, $prefix) {
    if (strpos($raw, $prefix) === 0) {
        $raw = substr($raw, strlen($prefix));
    }
    $items = json_decode($raw ?: '[]', true);
    return is_array($items) ? array_values($items) : [];
}

function read_items($dataFile, $prefix) {
    if (!is_file($dataFile)) return [];
    $handle = fopen($dataFile, 'r');
    if ($handle === false) return [];
    if (!flock($handle, LOCK_SH)) {
        fclose($handle);
        return [];
    }
    $raw = stream_get_contents($handle);
    flock($handle, LOCK_UN);
    fclose($handle);
    return decode_items($raw, $prefix);
}

function mutate_items($dataFile, $prefix, $callback) {
    $handle = fopen($dataFile, 'c+');
    if ($handle === false) respond(['ok' => false, 'error' => 'Unable to open the data file.'], 500);
    if (!flock($handle, LOCK_EX)) {
        fclose($handle);
        respond(['ok' => false, 'error' => 'Unable to lock the data file.'], 500);
    }

    rewind($handle);
    $items = decode_items(stream_get_contents($handle), $prefix);
    $result = $callback($items);
    $items = $result['items'];
    $json = json_encode(array_values($items), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);

    rewind($handle);
    $written = ftruncate($handle, 0) && fwrite($handle, $prefix . $json) !== false && fflush($handle);
    flock($handle, LOCK_UN);
    fclose($handle);

    if (!$written) respond(['ok' => false, 'error' => 'Unable to save the data.'], 500);
    return $result;
}

$action = $_GET['action'] ?? '';
if ($_SERVER['REQUEST_METHOD'] === 'GET' && $action === 'health') {
    $storageWritable = is_file($dataFile) ? is_writable($dataFile) : is_writable(__DIR__);
    respond(['ok' => true, 'storage' => $storageWritable ? 'writable' : 'readonly']);
}
if ($_SERVER['REQUEST_METHOD'] === 'GET' && $action === 'list') {
    respond(['ok' => true, 'alliances' => read_items($dataFile, $dataPrefix)]);
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    respond(['ok' => false, 'error' => 'Method not allowed.'], 405);
}

$csrf = (string)($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
if (empty($_SESSION['roster_csrf']) || !hash_equals((string)$_SESSION['roster_csrf'], $csrf)) {
    respond(['ok' => false, 'error' => 'Request verification failed. Refresh the page and try again.'], 403);
}

$contentLength = (int)($_SERVER['CONTENT_LENGTH'] ?? 0);
if ($contentLength > 100000) respond(['ok' => false, 'error' => 'Request is too large.'], 413);
$body = json_decode(file_get_contents('php://input') ?: '{}', true);
if (!is_array($body)) respond(['ok' => false, 'error' => 'Invalid request.'], 400);
$action = (string)($body['action'] ?? '');

if ($action === 'logout') {
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        $params = session_get_cookie_params();
        setcookie(session_name(), '', time() - 42000, $params['path'], '', true, true);
    }
    session_destroy();
    respond(['ok' => true]);
}

if ($action === 'create') {
    $result = mutate_items($dataFile, $dataPrefix, function ($items) {
        $alliance = [
            'id' => bin2hex(random_bytes(8)),
            'name' => 'New Union',
            'members' => normalize_members([]),
            'createdAt' => gmdate('c'),
            'updatedAt' => gmdate('c'),
        ];
        $items[] = $alliance;
        return ['items' => $items, 'alliance' => $alliance];
    });
    respond(['ok' => true, 'alliance' => $result['alliance']]);
}

$id = trim((string)($body['id'] ?? ''));
if (!preg_match('/^[a-f0-9]{16}$/', $id)) respond(['ok' => false, 'error' => 'Invalid Union ID.'], 400);

if ($action === 'update') {
    $name = truncate_text($body['name'] ?? '', 50);
    if ($name === '') respond(['ok' => false, 'error' => 'Enter a Union name.'], 400);
    $members = normalize_members($body['members'] ?? []);

    $result = mutate_items($dataFile, $dataPrefix, function ($items) use ($id, $name, $members) {
        $found = false;
        foreach ($items as $index => $item) {
            if ((string)($item['id'] ?? '') !== $id) continue;
            $items[$index]['name'] = $name;
            $items[$index]['members'] = $members;
            $items[$index]['updatedAt'] = gmdate('c');
            $found = true;
            break;
        }
        return ['items' => $items, 'found' => $found];
    });
    if (!$result['found']) respond(['ok' => false, 'error' => 'Union not found.'], 404);
    respond(['ok' => true]);
}

if ($action === 'delete') {
    $result = mutate_items($dataFile, $dataPrefix, function ($items) use ($id) {
        $next = [];
        $found = false;
        foreach ($items as $item) {
            if ((string)($item['id'] ?? '') === $id) {
                $found = true;
                continue;
            }
            $next[] = $item;
        }
        return ['items' => $next, 'found' => $found];
    });
    if (!$result['found']) respond(['ok' => false, 'error' => 'Union not found.'], 404);
    respond(['ok' => true]);
}

respond(['ok' => false, 'error' => 'Unknown action.'], 400);
