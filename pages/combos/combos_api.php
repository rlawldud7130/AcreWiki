<?php
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate');

function respond($payload, $status = 200) {
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function read_view_counts($dataFile) {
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
    $counts = json_decode($raw ?: '{}', true);
    return is_array($counts) ? $counts : [];
}

function increment_views($dataFile, $id) {
    $handle = fopen($dataFile, 'c+');
    if ($handle === false) respond(['ok' => false, 'error' => 'Cannot open view data.'], 500);
    if (!flock($handle, LOCK_EX)) {
        fclose($handle);
        respond(['ok' => false, 'error' => 'Cannot lock view data.'], 500);
    }

    rewind($handle);
    $raw = stream_get_contents($handle);
    $counts = json_decode($raw ?: '{}', true);
    if (!is_array($counts)) $counts = [];
    $counts[$id] = max(0, (int)($counts[$id] ?? 0)) + 1;

    $json = json_encode($counts, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
    rewind($handle);
    if (!ftruncate($handle, 0) || fwrite($handle, $json) === false || !fflush($handle)) {
        flock($handle, LOCK_UN);
        fclose($handle);
        respond(['ok' => false, 'error' => 'Cannot save view data.'], 500);
    }

    $views = $counts[$id];
    flock($handle, LOCK_UN);
    fclose($handle);
    return $views;
}

$dataDir = dirname(__DIR__) . DIRECTORY_SEPARATOR . 'guides' . DIRECTORY_SEPARATOR . 'data';
$dataFile = $dataDir . DIRECTORY_SEPARATOR . 'combo_views.json';
if (!is_dir($dataDir) && !mkdir($dataDir, 0775, true)) {
    respond(['ok' => false, 'error' => 'Cannot create data directory.'], 500);
}

$action = $_GET['action'] ?? $_POST['action'] ?? 'list';
if ($action === 'list') {
    respond(['ok' => true, 'views' => read_view_counts($dataFile)]);
}

if ($action === 'increment') {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') respond(['ok' => false, 'error' => 'Method not allowed.'], 405);
    $id = trim((string)($_POST['id'] ?? ''));
    if ($id === '' || !preg_match('/^[A-Za-z0-9_-]{1,160}$/', $id)) {
        respond(['ok' => false, 'error' => 'Invalid combo id.'], 400);
    }
    respond(['ok' => true, 'id' => $id, 'views' => increment_views($dataFile, $id)]);
}

respond(['ok' => false, 'error' => 'Unknown action.'], 400);
