<?php
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$allowedOrigins = [
    'https://jy7130.synology.me',
    'https://192-168-55-131.rlawldud7130.direct.quickconnect.to',
];
if (in_array($origin, $allowedOrigins, true)) {
    header('Access-Control-Allow-Origin: ' . $origin);
    header('Vary: Origin');
    header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type');
}
header('Content-Type: application/json; charset=utf-8');
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

$baseDir = __DIR__;
$dataDir = $baseDir . DIRECTORY_SEPARATOR . 'data';
$uploadDir = $baseDir . DIRECTORY_SEPARATOR . 'uploads';
$dataFile = $dataDir . DIRECTORY_SEPARATOR . 'guides.json';
$commentsFile = $dataDir . DIRECTORY_SEPARATOR . 'guide_comments.json';

function respond($payload, $status = 200) {
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function ensure_dirs($dataDir, $uploadDir) {
    if (!is_dir($dataDir) && !mkdir($dataDir, 0775, true)) {
        respond(['ok' => false, 'error' => 'Cannot create data directory.'], 500);
    }
    if (!is_dir($uploadDir) && !mkdir($uploadDir, 0775, true)) {
        respond(['ok' => false, 'error' => 'Cannot create uploads directory.'], 500);
    }
}

function read_items($dataFile) {
    if (!is_file($dataFile)) return [];
    $raw = file_get_contents($dataFile);
    $items = json_decode($raw ?: '[]', true);
    return is_array($items) ? $items : [];
}

function write_items($dataFile, $items) {
    $json = json_encode(array_values($items), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
    if (file_put_contents($dataFile, $json, LOCK_EX) === false) {
        respond(['ok' => false, 'error' => 'Cannot save guide data.'], 500);
    }
}

function get_guide_and_increment_views($dataFile, $id) {
    $handle = fopen($dataFile, 'c+');
    if ($handle === false) {
        respond(['ok' => false, 'error' => 'Cannot open guide data.'], 500);
    }

    if (!flock($handle, LOCK_EX)) {
        fclose($handle);
        respond(['ok' => false, 'error' => 'Cannot lock guide data.'], 500);
    }

    rewind($handle);
    $raw = stream_get_contents($handle);
    $items = json_decode($raw ?: '[]', true);
    if (!is_array($items)) $items = [];

    $found = null;
    foreach ($items as $index => $item) {
        if ((string)($item['id'] ?? '') !== $id) continue;
        $items[$index]['views'] = max(0, (int)($item['views'] ?? 0)) + 1;
        $found = $items[$index];
        break;
    }

    if ($found !== null) {
        $json = json_encode(array_values($items), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
        rewind($handle);
        if (!ftruncate($handle, 0) || fwrite($handle, $json) === false || !fflush($handle)) {
            flock($handle, LOCK_UN);
            fclose($handle);
            respond(['ok' => false, 'error' => 'Cannot save guide views.'], 500);
        }
    }

    flock($handle, LOCK_UN);
    fclose($handle);
    return $found;
}

function read_comments($commentsFile) {
    if (!is_file($commentsFile)) return [];
    $raw = file_get_contents($commentsFile);
    $items = json_decode($raw ?: '[]', true);
    return is_array($items) ? $items : [];
}

function write_comments($commentsFile, $items) {
    $json = json_encode(array_values($items), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
    if (file_put_contents($commentsFile, $json, LOCK_EX) === false) {
        respond(['ok' => false, 'error' => 'Cannot save comment data.'], 500);
    }
}

function clean_text($value, $limit) {
    $value = trim(strip_tags((string)$value));
    if (function_exists('mb_substr')) return mb_substr($value, 0, $limit);
    return substr($value, 0, $limit * 3);
}

function clean_rich_html($value) {
    $html = trim((string)$value);
    if ($html === '') return '';
    if (strlen($html) > 30000) $html = substr($html, 0, 30000);

    if (!class_exists('DOMDocument')) {
        return nl2br(htmlspecialchars(clean_text($html, 6000), ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'));
    }

    $previous = libxml_use_internal_errors(true);
    $doc = new DOMDocument('1.0', 'UTF-8');
    $doc->loadHTML(
        '<?xml encoding="UTF-8"><div id="guide-rich-root">' . $html . '</div>',
        LIBXML_HTML_NOIMPLIED | LIBXML_HTML_NODEFDTD
    );
    libxml_clear_errors();
    libxml_use_internal_errors($previous);

    $root = $doc->getElementById('guide-rich-root');
    if (!$root) return '';
    $allowed = ['p', 'div', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'ul', 'ol', 'li', 'blockquote', 'h2', 'h3', 'a', 'span', 'font', 'hr', 'sub', 'sup', 'table', 'tbody', 'tr', 'th', 'td'];

    $sanitizeNode = function($node) use (&$sanitizeNode, $allowed) {
        $children = [];
        foreach ($node->childNodes as $child) $children[] = $child;
        foreach ($children as $child) {
            if ($child->nodeType !== XML_ELEMENT_NODE) continue;
            $sanitizeNode($child);
            $tag = strtolower($child->nodeName);
            if (!in_array($tag, $allowed, true)) {
                while ($child->firstChild) $node->insertBefore($child->firstChild, $child);
                $node->removeChild($child);
                continue;
            }

            $align = '';
            if ($child->hasAttribute('style') && preg_match('/(?:^|;)\s*text-align\s*:\s*(left|center|right|justify)\s*(?:;|$)/i', $child->getAttribute('style'), $match)) {
                $align = strtolower($match[1]);
            } elseif ($child->hasAttribute('align') && preg_match('/^(left|center|right|justify)$/i', $child->getAttribute('align'), $match)) {
                $align = strtolower($match[1]);
            }
            $style = $child->getAttribute('style');
            $color = '';
            if (preg_match('/(?:^|;)\s*color\s*:\s*(#[0-9a-fA-F]{3,8}|rgba?\([0-9.,\s%]+\))\s*(?:;|$)/i', $style, $match)) {
                $color = $match[1];
            } elseif ($tag === 'font' && preg_match('/^(#[0-9a-fA-F]{3,8}|rgba?\([0-9.,\s%]+\))$/i', $child->getAttribute('color'), $match)) {
                $color = $match[1];
            }
            $background = '';
            if (preg_match('/(?:^|;)\s*background-color\s*:\s*(#[0-9a-fA-F]{3,8}|rgba?\([0-9.,\s%]+\))\s*(?:;|$)/i', $style, $match)) {
                $background = $match[1];
            }
            $fontSize = '';
            if (preg_match('/(?:^|;)\s*font-size\s*:\s*(0\.75|0\.875|1|1\.25|1\.5|2|2\.5)rem\s*(?:;|$)/i', $style, $match)) {
                $fontSize = $match[1] . 'rem';
            } elseif ($tag === 'font') {
                $legacySizes = [1 => '0.75rem', 2 => '0.875rem', 3 => '1rem', 4 => '1.25rem', 5 => '1.5rem', 6 => '2rem', 7 => '2.5rem'];
                $fontSize = $legacySizes[(int)$child->getAttribute('size')] ?? '';
            }
            $href = $tag === 'a' ? trim($child->getAttribute('href')) : '';
            while ($child->attributes->length) $child->removeAttributeNode($child->attributes->item(0));
            $cleanStyles = [];
            if ($align !== '') $cleanStyles[] = 'text-align: ' . $align;
            if ($color !== '') $cleanStyles[] = 'color: ' . $color;
            if ($background !== '') $cleanStyles[] = 'background-color: ' . $background;
            if ($fontSize !== '') $cleanStyles[] = 'font-size: ' . $fontSize;
            if (count($cleanStyles)) $child->setAttribute('style', implode('; ', $cleanStyles));
            if ($tag === 'a' && preg_match('/^(https?:\/\/|mailto:)/i', $href)) {
                $child->setAttribute('href', $href);
                $child->setAttribute('target', '_blank');
                $child->setAttribute('rel', 'noopener noreferrer');
            }
        }
    };
    $sanitizeNode($root);

    $clean = '';
    foreach ($root->childNodes as $child) $clean .= $doc->saveHTML($child);
    return trim($clean);
}

function clean_label_color($value) {
    $value = trim((string)$value);
    return preg_match('/^#[0-9a-fA-F]{6}$/', $value) ? $value : '#8B6B42';
}

function openai_api_key() {
    $key = getenv('OPENAI_API_KEY');
    if (!$key && isset($_SERVER['OPENAI_API_KEY'])) $key = $_SERVER['OPENAI_API_KEY'];
    if (!$key) {
        $configFile = __DIR__ . DIRECTORY_SEPARATOR . 'openai_config.php';
        if (is_file($configFile)) {
            ob_start();
            $config = include $configFile;
            ob_end_clean();
            if (is_array($config)) $key = $config['api_key'] ?? '';
        }
    }
    return trim((string)$key);
}

function openai_guide_model() {
    $model = getenv('OPENAI_GUIDE_MODEL');
    if (!$model && isset($_SERVER['OPENAI_GUIDE_MODEL'])) $model = $_SERVER['OPENAI_GUIDE_MODEL'];
    if (!$model) {
        $configFile = __DIR__ . DIRECTORY_SEPARATOR . 'openai_config.php';
        if (is_file($configFile)) {
            ob_start();
            $config = include $configFile;
            ob_end_clean();
            if (is_array($config)) $model = $config['model'] ?? '';
        }
    }
    $model = trim((string)$model);
    return $model !== '' ? $model : 'gpt-5.5';
}

function extract_response_text($payload) {
    if (isset($payload['output_text']) && is_string($payload['output_text'])) {
        return trim($payload['output_text']);
    }

    $parts = [];
    foreach (($payload['output'] ?? []) as $item) {
        foreach (($item['content'] ?? []) as $content) {
            if (isset($content['text']) && is_string($content['text'])) $parts[] = $content['text'];
        }
    }
    return trim(implode("\n", $parts));
}

function decode_json_object($text) {
    $text = trim($text);
    $decoded = json_decode($text, true);
    if (is_array($decoded)) return $decoded;

    if (preg_match('/\{(?:[^{}]|(?R))*\}/s', $text, $matches)) {
        $decoded = json_decode($matches[0], true);
        if (is_array($decoded)) return $decoded;
    }

    return null;
}

function post_json_with_curl_cli($url, $headers, $body, $timeout) {
    if (!function_exists('shell_exec')) return [false, 0, 'shell_exec is disabled.'];

    $tmpDir = sys_get_temp_dir();
    $base = tempnam($tmpDir, 'openai_');
    if (!$base) return [false, 0, 'Cannot create temporary curl files.'];

    $configFile = $base . '.conf';
    $bodyFile = $base . '.json';
    @unlink($base);

    $config = [
        'url = "' . addcslashes($url, "\\\"") . '"',
        'request = "POST"',
        'silent',
        'show-error',
        'location',
        'max-time = ' . (int)$timeout,
        'data = "@' . addcslashes($bodyFile, "\\\"") . '"',
        'write-out = "\\n%{http_code}"',
    ];
    foreach ($headers as $header) {
        $config[] = 'header = "' . addcslashes($header, "\\\"") . '"';
    }

    if (file_put_contents($configFile, implode("\n", $config)) === false ||
        file_put_contents($bodyFile, $body) === false) {
        @unlink($configFile);
        @unlink($bodyFile);
        return [false, 0, 'Cannot write temporary curl files.'];
    }

    $output = shell_exec('curl -K ' . escapeshellarg($configFile) . ' 2>&1');
    @unlink($configFile);
    @unlink($bodyFile);

    if (!is_string($output) || $output === '') {
        return [false, 0, 'curl command failed or returned no output.'];
    }

    $lines = preg_split('/\r?\n/', rtrim($output));
    $last = array_pop($lines);
    $status = ctype_digit((string)$last) ? (int)$last : 0;
    $responseBody = implode("\n", $lines);

    return [$responseBody, $status, $status > 0 ? '' : trim($output)];
}

function post_json($url, $headers, $payload, $timeout = 45) {
    $body = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST => true,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_POSTFIELDS => $body,
            CURLOPT_TIMEOUT => $timeout,
        ]);

        $raw = curl_exec($ch);
        $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $error = curl_error($ch);
        curl_close($ch);

        return [$raw, $status, $error];
    }

    $context = stream_context_create([
        'http' => [
            'method' => 'POST',
            'header' => implode("\r\n", $headers),
            'content' => $body,
            'ignore_errors' => true,
            'timeout' => $timeout,
        ],
    ]);

    $raw = @file_get_contents($url, false, $context);
    $status = 0;
    foreach (($http_response_header ?? []) as $header) {
        if (preg_match('/^HTTP\/\S+\s+(\d+)/', $header, $matches)) {
            $status = (int)$matches[1];
            break;
        }
    }

    if ($raw !== false) return [$raw, $status, ''];

    $lastError = error_get_last();
    $streamError = $lastError['message'] ?? 'HTTP stream request failed.';

    $parts = parse_url($url);
    $host = $parts['host'] ?? '';
    $path = ($parts['path'] ?? '/') . (isset($parts['query']) ? '?' . $parts['query'] : '');
    if ($host === '' || !function_exists('stream_socket_client')) {
        return post_json_with_curl_cli($url, $headers, $body, $timeout);
    }

    $errno = 0;
    $errstr = '';
    $socket = @stream_socket_client(
        'ssl://' . $host . ':443',
        $errno,
        $errstr,
        $timeout,
        STREAM_CLIENT_CONNECT,
        stream_context_create(['ssl' => ['SNI_enabled' => true, 'peer_name' => $host]])
    );
    if (!$socket) {
        [$cliRaw, $cliStatus, $cliError] = post_json_with_curl_cli($url, $headers, $body, $timeout);
        if ($cliRaw !== false && $cliError === '') return [$cliRaw, $cliStatus, ''];
        return [false, 0, trim($streamError . ' ' . $errstr . ' ' . $cliError)];
    }

    stream_set_timeout($socket, $timeout);
    $requestHeaders = array_merge([
        'POST ' . $path . ' HTTP/1.1',
        'Host: ' . $host,
        'Content-Length: ' . strlen($body),
        'Connection: close',
    ], $headers);
    fwrite($socket, implode("\r\n", $requestHeaders) . "\r\n\r\n" . $body);

    $response = '';
    while (!feof($socket)) {
        $response .= fread($socket, 8192);
    }
    fclose($socket);

    [$head, $responseBody] = array_pad(explode("\r\n\r\n", $response, 2), 2, '');
    if (preg_match('/^HTTP\/\S+\s+(\d+)/', $head, $matches)) {
        $status = (int)$matches[1];
    }
    if (stripos($head, 'Transfer-Encoding: chunked') !== false) {
        $decodedBody = '';
        while ($responseBody !== '') {
            $lineEnd = strpos($responseBody, "\r\n");
            if ($lineEnd === false) break;
            $length = hexdec(substr($responseBody, 0, $lineEnd));
            if ($length <= 0) break;
            $decodedBody .= substr($responseBody, $lineEnd + 2, $length);
            $responseBody = substr($responseBody, $lineEnd + 2 + $length + 2);
        }
        $responseBody = $decodedBody;
    }

    return [$responseBody, $status, ''];
}

function polish_guide_with_openai($title, $blocks) {
    $apiKey = openai_api_key();
    if ($apiKey === '') {
        respond(['ok' => false, 'error' => 'OPENAI_API_KEY is not configured on the server.'], 500);
    }

    $sourceText = [];
    foreach ($blocks as $index => $block) {
        if (($block['type'] ?? '') !== 'text') continue;
        $text = clean_text($block['text'] ?? '', 6000);
        if ($text !== '') $sourceText[] = '본문 ' . ($index + 1) . ":\n" . $text;
    }

    $input = "제목:\n" . $title . "\n\n" . implode("\n\n", $sourceText);
    $payload = [
        'model' => openai_guide_model(),
        'instructions' => implode("\n", [
            '너는 한국어 게임 위키의 공략 편집자다.',
            '사용자가 두서없이 적은 메모를 읽고, 과장된 정보 추가 없이 자연스럽고 신뢰감 있는 공략 글로 정리한다.',
            '원문에 없는 수치, 캐릭터명, 장비명, 스킬명은 새로 만들지 않는다.',
            '제목은 짧고 검색하기 좋게 다듬고, 본문은 문단과 불릿을 섞어 읽기 쉽게 만든다.',
            '반드시 JSON 객체만 반환한다. 형식: {"title":"...","blocks":[{"type":"text","text":"..."}],"content":"..."}',
        ]),
        'input' => $input,
        'max_output_tokens' => 1800,
    ];

    [$raw, $status, $requestError] = post_json('https://api.openai.com/v1/responses', [
        'Content-Type: application/json',
        'Authorization: Bearer ' . $apiKey,
    ], $payload);

    if ($raw === false || $requestError !== '') {
        respond(['ok' => false, 'error' => 'OpenAI request failed: ' . $requestError], 502);
    }

    $response = json_decode($raw, true);
    if ($status < 200 || $status >= 300) {
        $message = $response['error']['message'] ?? 'OpenAI API returned an error.';
        respond(['ok' => false, 'error' => $message], 502);
    }

    $text = extract_response_text(is_array($response) ? $response : []);
    $guide = decode_json_object($text);
    if (!is_array($guide)) {
        respond(['ok' => false, 'error' => 'AI response could not be parsed.'], 502);
    }

    $cleanBlocks = [];
    foreach (($guide['blocks'] ?? []) as $block) {
        if (($block['type'] ?? '') !== 'text') continue;
        $text = clean_text($block['text'] ?? '', 6000);
        if ($text !== '') $cleanBlocks[] = ['type' => 'text', 'text' => $text];
    }
    if (!count($cleanBlocks)) {
        $content = clean_text($guide['content'] ?? $text, 6000);
        if ($content !== '') $cleanBlocks[] = ['type' => 'text', 'text' => $content];
    }

    $cleanTitle = clean_text($guide['title'] ?? $title, 120);
    $mergedText = '';
    foreach ($cleanBlocks as $block) {
        $blockText = trim((string)($block['text'] ?? ''));
        if ($blockText !== '') $mergedText .= ($mergedText === '' ? '' : "\n\n") . $blockText;
    }
    $content = clean_text($mergedText !== '' ? $mergedText : ($guide['content'] ?? ''), 6000);
    $cleanBlocks = $content !== '' ? [['type' => 'text', 'text' => $content]] : [];

    return [
        'title' => $cleanTitle !== '' ? $cleanTitle : $title,
        'blocks' => $cleanBlocks,
        'content' => $content,
    ];
}

function save_upload($file, $uploadDir) {
    if (($file['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) return '';
    if (($file['error'] ?? UPLOAD_ERR_OK) !== UPLOAD_ERR_OK) {
        respond(['ok' => false, 'error' => 'Image upload failed.'], 400);
    }
    if (($file['size'] ?? 0) > 10 * 1024 * 1024) {
        respond(['ok' => false, 'error' => 'Image must be 10MB or smaller.'], 400);
    }

    $tmp = $file['tmp_name'] ?? '';
    $info = @getimagesize($tmp);
    if (!$info) respond(['ok' => false, 'error' => 'Only image files can be uploaded.'], 400);

    $mime = $info['mime'] ?? '';
    $extMap = [
        'image/jpeg' => 'jpg',
        'image/png' => 'png',
        'image/gif' => 'gif',
        'image/webp' => 'webp',
    ];
    if (!isset($extMap[$mime])) {
        respond(['ok' => false, 'error' => 'Only jpg, png, gif, webp images can be uploaded.'], 400);
    }

    $name = bin2hex(random_bytes(8)) . '.' . $extMap[$mime];
    $dest = $uploadDir . DIRECTORY_SEPARATOR . $name;
    if (!move_uploaded_file($tmp, $dest)) {
        $lastError = error_get_last();
        respond([
            'ok' => false,
            'error' => 'Cannot save image.',
            'debug' => [
                'uploadDir' => $uploadDir,
                'uploadDirExists' => is_dir($uploadDir),
                'uploadDirWritable' => is_writable($uploadDir),
                'tmpFileExists' => is_file($tmp),
                'destination' => $dest,
                'lastError' => $lastError['message'] ?? '',
            ],
        ], 500);
    }

    return './uploads/' . $name;
}

function uploaded_image_paths($item) {
    $paths = [];
    if (isset($item['thumbnail'])) $paths[] = (string)$item['thumbnail'];
    if (isset($item['blocks']) && is_array($item['blocks'])) {
        foreach ($item['blocks'] as $block) {
            if (($block['type'] ?? '') === 'image' && isset($block['src'])) {
                $paths[] = (string)$block['src'];
            }
            if (($block['type'] ?? '') === 'image' && isset($block['images']) && is_array($block['images'])) {
                foreach ($block['images'] as $image) {
                    if (isset($image['src'])) $paths[] = (string)$image['src'];
                }
            }
        }
    }
    return array_values(array_unique($paths));
}

function remove_uploaded_path($src) {
    if (strpos($src, './uploads/') !== 0) return;
    $path = __DIR__ . DIRECTORY_SEPARATOR . str_replace(['./', '/'], ['', DIRECTORY_SEPARATOR], $src);
    if (is_file($path)) @unlink($path);
}

function remove_uploaded_images($item) {
    foreach (uploaded_image_paths($item) as $src) remove_uploaded_path($src);
}

function build_item_blocks($rawBlocks, $uploadDir) {
    $blocks = [];
    $summary = '';
    $thumbnail = '';

    foreach ($rawBlocks as $block) {
        $type = $block['type'] ?? '';
        if ($type === 'text') {
            $text = clean_text($block['text'] ?? '', 6000);
            if ($text === '') continue;
            if ($summary === '') $summary = $text;
            $textBlock = ['type' => 'text', 'text' => $text];
            $html = clean_rich_html($block['html'] ?? '');
            if ($html !== '') $textBlock['html'] = $html;
            $blocks[] = $textBlock;
            continue;
        }

        if ($type === 'image') {
            $rawImages = isset($block['images']) && is_array($block['images'])
                ? array_slice($block['images'], 0, 3)
                : [$block];
            $images = [];
            $defaultImageWidth = max(20, (int)floor(100 / max(1, count($rawImages))));
            foreach ($rawImages as $rawImage) {
                $src = '';
                $fileKey = (string)($rawImage['fileKey'] ?? '');
                if ($fileKey !== '' && isset($_FILES[$fileKey])) {
                    $src = save_upload($_FILES[$fileKey], $uploadDir);
                } elseif (isset($rawImage['src'])) {
                    $src = clean_text($rawImage['src'], 400);
                }
                $imageRotationValue = (int)($rawImage['rotation'] ?? ($block['rotation'] ?? 0));
                $imageRotation = (($imageRotationValue + 180) % 360 + 360) % 360 - 180;
                $imageWidth = max(20, min(100, (int)($rawImage['width'] ?? ($block['width'] ?? $defaultImageWidth))));
                if ($src !== '') $images[] = [
                    'src' => $src,
                    'rotation' => $imageRotation,
                    'width' => $imageWidth,
                ];
            }

            if (!count($images)) continue;
            if ($thumbnail === '') $thumbnail = $images[0]['src'];
            $align = in_array(($block['align'] ?? ''), ['left', 'center', 'right'], true) ? $block['align'] : 'center';
            $width = max(20, min(100, (int)($block['width'] ?? 100)));
            $rotationValue = (int)($block['rotation'] ?? 0);
            $rotation = (($rotationValue + 180) % 360 + 360) % 360 - 180;
            $height = max(160, min(480, (int)($block['height'] ?? 260)));
            $blocks[] = [
                'type' => 'image',
                'src' => $images[0]['src'],
                'images' => $images,
                'align' => $align,
                'width' => $width,
                'rotation' => $rotation,
                'height' => $height,
            ];
        }
    }

    return [$blocks, $summary, $thumbnail];
}

function request_author_payload($existing = []) {
    return [
        'authorName' => clean_text($_POST['authorName'] ?? ($existing['authorName'] ?? ''), 80),
        'authorUid' => clean_text($_POST['authorUid'] ?? ($existing['authorUid'] ?? ''), 160),
        'authorEmail' => clean_text($_POST['authorEmail'] ?? ($existing['authorEmail'] ?? ''), 160),
    ];
}

ensure_dirs($dataDir, $uploadDir);
$action = $_GET['action'] ?? $_POST['action'] ?? 'list';

if ($action === 'list') {
    $items = read_items($dataFile);
    usort($items, function($a, $b) {
        return strcmp((string)($b['createdAt'] ?? ''), (string)($a['createdAt'] ?? ''));
    });
    respond(['ok' => true, 'items' => $items]);
}

if ($action === 'get') {
    $id = trim((string)($_GET['id'] ?? ''));
    if ($id === '') respond(['ok' => false, 'error' => 'Missing guide id.'], 400);
    $item = get_guide_and_increment_views($dataFile, $id);
    if ($item !== null) respond(['ok' => true, 'item' => $item]);
    respond(['ok' => false, 'error' => 'Guide not found.'], 404);
}

if ($action === 'comments') {
    $guideId = trim((string)($_GET['guideId'] ?? ''));
    if ($guideId === '') respond(['ok' => false, 'error' => 'Missing guide id.'], 400);

    $comments = array_values(array_filter(read_comments($commentsFile), function($comment) use ($guideId) {
        return (string)($comment['guideId'] ?? '') === $guideId;
    }));

    usort($comments, function($a, $b) {
        return strcmp((string)($a['createdAt'] ?? ''), (string)($b['createdAt'] ?? ''));
    });

    respond(['ok' => true, 'comments' => $comments]);
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    respond(['ok' => false, 'error' => 'Method not allowed.'], 405);
}

if ($action === 'profile_image_upload') {
    $authorUid = clean_text($_POST['authorUid'] ?? '', 160);
    if ($authorUid === '') respond(['ok' => false, 'error' => 'Login is required.'], 400);
    if (!isset($_FILES['profileImage'])) respond(['ok' => false, 'error' => 'Select an image.'], 400);

    $path = save_upload($_FILES['profileImage'], $uploadDir);
    if ($path === '') respond(['ok' => false, 'error' => 'Select an image.'], 400);

    respond([
        'ok' => true,
        'src' => '/pages/guides/uploads/' . basename($path),
    ]);
}

if ($action === 'polish') {
    $title = clean_text($_POST['title'] ?? '', 120);
    $rawBlocks = json_decode((string)($_POST['blocks'] ?? '[]'), true);
    if (!is_array($rawBlocks)) $rawBlocks = [];

    $hasText = false;
    foreach ($rawBlocks as $block) {
        if (($block['type'] ?? '') === 'text' && trim((string)($block['text'] ?? '')) !== '') {
            $hasText = true;
            break;
        }
    }

    if ($title === '' && !$hasText) {
        respond(['ok' => false, 'error' => 'Title or guide text is required.'], 400);
    }

    respond(['ok' => true, 'guide' => polish_guide_with_openai($title, $rawBlocks)]);
}

if ($action === 'create' || $action === 'update') {
    $title = clean_text($_POST['title'] ?? '', 120);
    $labelText = clean_text($_POST['labelText'] ?? '', 5);
    $labelColor = clean_label_color($_POST['labelColor'] ?? '');
    $rawBlocks = json_decode((string)($_POST['blocks'] ?? '[]'), true);
    if ($title === '' || !is_array($rawBlocks)) {
        respond(['ok' => false, 'error' => 'Title and content are required.'], 400);
    }

    [$blocks, $summary, $thumbnail] = build_item_blocks($rawBlocks, $uploadDir);
    if (!count($blocks)) {
        respond(['ok' => false, 'error' => 'Add at least one text or image block.'], 400);
    }
    if ($thumbnail === '') $thumbnail = '../../img/main.png';

    $items = read_items($dataFile);

    if ($action === 'create') {
        $item = array_merge([
            'id' => bin2hex(random_bytes(8)),
            'title' => $title,
            'labelText' => $labelText,
            'labelColor' => $labelColor,
            'content' => $summary,
            'thumbnail' => $thumbnail,
            'blocks' => $blocks,
            'views' => 0,
            'createdAt' => date(DATE_ATOM),
            'updatedAt' => date(DATE_ATOM),
        ], request_author_payload());
        $items[] = $item;
        write_items($dataFile, $items);
        respond(['ok' => true, 'item' => $item]);
    }

    $id = trim((string)($_POST['id'] ?? ''));
    if ($id === '') respond(['ok' => false, 'error' => 'Missing guide id for update.'], 400);

    foreach ($items as $index => $oldItem) {
        if (($oldItem['id'] ?? '') !== $id) continue;

        $item = array_merge($oldItem, [
            'title' => $title,
            'labelText' => $labelText,
            'labelColor' => $labelColor,
            'content' => $summary,
            'thumbnail' => $thumbnail,
            'blocks' => $blocks,
            'updatedAt' => date(DATE_ATOM),
        ], request_author_payload($oldItem));

        $nextImages = uploaded_image_paths($item);
        foreach (uploaded_image_paths($oldItem) as $oldSrc) {
            if (!in_array($oldSrc, $nextImages, true)) remove_uploaded_path($oldSrc);
        }

        $items[$index] = $item;
        write_items($dataFile, $items);
        respond(['ok' => true, 'item' => $item]);
    }

    respond(['ok' => false, 'error' => 'Guide not found for update.'], 404);
}

if ($action === 'delete') {
    $id = trim((string)($_POST['id'] ?? ''));
    if ($id === '') respond(['ok' => false, 'error' => 'Missing guide id for delete.'], 400);

    $items = read_items($dataFile);
    $next = [];
    foreach ($items as $item) {
        if (($item['id'] ?? '') === $id) {
            remove_uploaded_images($item);
            continue;
        }
        $next[] = $item;
    }
    write_items($dataFile, $next);

    $comments = array_values(array_filter(read_comments($commentsFile), function($comment) use ($id) {
        return (string)($comment['guideId'] ?? '') !== $id;
    }));
    write_comments($commentsFile, $comments);

    respond(['ok' => true]);
}

if ($action === 'comment') {
    $guideId = clean_text($_POST['guideId'] ?? '', 160);
    $parentId = clean_text($_POST['parentId'] ?? '', 160);
    $body = clean_text($_POST['body'] ?? '', 800);
    $authorUid = clean_text($_POST['authorUid'] ?? '', 160);
    $authorName = clean_text($_POST['authorName'] ?? '', 80);
    $authorProfileImage = clean_text($_POST['authorProfileImage'] ?? '', 400);

    if ($guideId === '' || $body === '' || $authorUid === '' || $authorName === '') {
        respond(['ok' => false, 'error' => 'Guide, comment, and author are required.'], 400);
    }

    $guideExists = false;
    foreach (read_items($dataFile) as $item) {
        if (($item['id'] ?? '') === $guideId) {
            $guideExists = true;
            break;
        }
    }
    if (!$guideExists) respond(['ok' => false, 'error' => 'Guide not found.'], 404);

    $comments = read_comments($commentsFile);
    if ($parentId !== '') {
        $parentExists = false;
        foreach ($comments as $comment) {
            if (($comment['id'] ?? '') === $parentId && ($comment['guideId'] ?? '') === $guideId && empty($comment['parentId'])) {
                $parentExists = true;
                break;
            }
        }
        if (!$parentExists) respond(['ok' => false, 'error' => 'Parent comment not found.'], 404);
    }

    $comment = [
        'id' => bin2hex(random_bytes(8)),
        'guideId' => $guideId,
        'parentId' => $parentId,
        'body' => $body,
        'authorUid' => $authorUid,
        'authorName' => $authorName,
        'authorProfileImage' => $authorProfileImage,
        'createdAt' => date(DATE_ATOM),
    ];

    $comments[] = $comment;
    write_comments($commentsFile, $comments);
    respond(['ok' => true, 'comment' => $comment]);
}

if ($action === 'delete_comment') {
    $guideId = clean_text($_POST['guideId'] ?? '', 160);
    $commentId = clean_text($_POST['commentId'] ?? '', 160);
    $requesterUid = clean_text($_POST['requesterUid'] ?? '', 160);
    $requesterRole = clean_text($_POST['requesterRole'] ?? '', 80);

    if ($guideId === '' || $commentId === '' || $requesterUid === '') {
        respond(['ok' => false, 'error' => 'Guide, comment, and requester are required.'], 400);
    }

    $comments = read_comments($commentsFile);
    $target = null;
    foreach ($comments as $comment) {
        if (($comment['guideId'] ?? '') === $guideId && ($comment['id'] ?? '') === $commentId) {
            $target = $comment;
            break;
        }
    }

    if (!$target) respond(['ok' => false, 'error' => 'Comment not found.'], 404);

    $managerRoles = ['admin', 'party_leader', 'alliance_leader', 'master'];
    $canDelete = ($target['authorUid'] ?? '') === $requesterUid || in_array($requesterRole, $managerRoles, true);
    if (!$canDelete) respond(['ok' => false, 'error' => 'Cannot delete this comment.'], 403);

    $next = array_values(array_filter($comments, function($comment) use ($guideId, $commentId) {
        if (($comment['guideId'] ?? '') !== $guideId) return true;
        if (($comment['id'] ?? '') === $commentId) return false;
        if (($comment['parentId'] ?? '') === $commentId) return false;
        return true;
    }));

    write_comments($commentsFile, $next);
    respond(['ok' => true]);
}

respond(['ok' => false, 'error' => 'Unknown request.'], 400);
