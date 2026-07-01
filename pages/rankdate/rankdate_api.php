<?php
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$allowedOrigins = [
    'https://jy7130.synology.me',
    'https://192-168-55-131.rlawldud7130.direct.quickconnect.to',
];
if (in_array($origin, $allowedOrigins, true)) {
    header('Access-Control-Allow-Origin: ' . $origin);
    header('Vary: Origin');
    header('Access-Control-Allow-Methods: POST, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type');
}
header('Content-Type: application/json; charset=utf-8');
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

function respond($payload, $status = 200) {
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function clean_text($value, $limit) {
    $value = trim(strip_tags((string)$value));
    if (function_exists('mb_substr')) return mb_substr($value, 0, $limit);
    return substr($value, 0, $limit * 3);
}

function openai_api_key() {
    $key = getenv('OPENAI_API_KEY');
    if (!$key && isset($_SERVER['OPENAI_API_KEY'])) $key = $_SERVER['OPENAI_API_KEY'];
    if (!$key) {
        $configFile = __DIR__ . DIRECTORY_SEPARATOR . '..' . DIRECTORY_SEPARATOR . 'guides' . DIRECTORY_SEPARATOR . 'openai_config.php';
        if (is_file($configFile)) {
            ob_start();
            $config = include $configFile;
            ob_end_clean();
            if (is_array($config)) $key = $config['api_key'] ?? '';
        }
    }
    return trim((string)$key);
}

function openai_rank_model() {
    $model = getenv('OPENAI_RANK_MODEL');
    if (!$model && isset($_SERVER['OPENAI_RANK_MODEL'])) $model = $_SERVER['OPENAI_RANK_MODEL'];
    if (!$model) {
        $configFile = __DIR__ . DIRECTORY_SEPARATOR . '..' . DIRECTORY_SEPARATOR . 'guides' . DIRECTORY_SEPARATOR . 'openai_config.php';
        if (is_file($configFile)) {
            ob_start();
            $config = include $configFile;
            ob_end_clean();
            if (is_array($config)) $model = $config['rank_model'] ?? ($config['model'] ?? '');
        }
    }
    $model = trim((string)$model);
    return $model !== '' ? $model : 'gpt-5.5';
}

function extract_response_text($payload) {
    if (isset($payload['output_text']) && is_string($payload['output_text'])) return trim($payload['output_text']);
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
    $base = tempnam(sys_get_temp_dir(), 'openai_');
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
    foreach ($headers as $header) $config[] = 'header = "' . addcslashes($header, "\\\"") . '"';

    if (file_put_contents($configFile, implode("\n", $config)) === false ||
        file_put_contents($bodyFile, $body) === false) {
        @unlink($configFile);
        @unlink($bodyFile);
        return [false, 0, 'Cannot write temporary curl files.'];
    }

    $output = shell_exec('curl -K ' . escapeshellarg($configFile) . ' 2>&1');
    @unlink($configFile);
    @unlink($bodyFile);

    if (!is_string($output) || $output === '') return [false, 0, 'curl command failed or returned no output.'];
    $lines = preg_split('/\r?\n/', rtrim($output));
    $last = array_pop($lines);
    $status = ctype_digit((string)$last) ? (int)$last : 0;
    return [implode("\n", $lines), $status, $status > 0 ? '' : trim($output)];
}

function post_json($url, $headers, $payload, $timeout = 60) {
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
    return post_json_with_curl_cli($url, $headers, $body, $timeout);
}

function normalize_active($value) {
    $raw = trim((string)$value);
    if ($raw === 'full' || $raw === '풀참') return ['value' => 'full', 'label' => '풀참', 'score' => 5];
    if ($raw === 'mostly' || $raw === '대부분 참여' || $raw === 'absent_2_3' || $raw === '2~3일 미참') return ['value' => 'mostly', 'label' => '대부분 참여', 'score' => 4];
    if ($raw === 'normal' || $raw === '보통') return ['value' => 'normal', 'label' => '보통', 'score' => 3];
    if ($raw === 'rare' || $raw === '가끔 참여' || $raw === 'absent_half' || $raw === '반이상 미참') return ['value' => 'rare', 'label' => '가끔 참여', 'score' => 2];
    if ($raw === 'missing' || $raw === '미참') return ['value' => 'missing', 'label' => '미참', 'score' => 1];
    return ['value' => 'normal', 'label' => '보통', 'score' => 3];
}

function troop_names($value) {
    if (!is_array($value)) return [];
    $names = [];
    foreach ($value as $item) {
        if (is_string($item)) $name = $item;
        else $name = $item['title'] ?? ($item['name'] ?? ($item['id'] ?? ''));
        $name = clean_text($name, 40);
        if ($name !== '') $names[] = $name;
    }
    return array_values(array_unique($names));
}

function normalize_participants($items) {
    $participants = [];
    foreach ($items as $index => $item) {
        if (!is_array($item)) continue;
        $active = normalize_active($item['activeLevel'] ?? '');
        $subAccounts = [];
        foreach (($item['subAccounts'] ?? []) as $sub) {
            if (!is_array($sub)) continue;
            $nickname = clean_text($sub['nickname'] ?? '', 40);
            $uid = clean_text($sub['uid'] ?? '', 60);
            if ($nickname === '' && $uid === '') continue;
            $subAccounts[] = [
                'nickname' => $nickname,
                'uid' => $uid,
                'request' => (($sub['request'] ?? '') === 'must_include') ? 'must_include' : 'if_space',
            ];
        }
        $participants[] = [
            'participantKey' => clean_text($item['participantKey'] ?? ('p' . $index), 80),
            'uid' => clean_text($item['mainAccountUid'] ?? ($item['uid'] ?? ('p' . $index)), 80),
            'name' => clean_text($item['mainAccountNickname'] ?? ($item['name'] ?? ('참가자' . ($index + 1))), 60),
            'preferredGroup' => (($item['preferredGroup'] ?? '') === 'second') ? 'second' : 'first',
            'preferredPartner' => clean_text($item['preferredPartner'] ?? '', 120),
            'activeLevel' => $active['value'],
            'activeLabel' => $active['label'],
            'activeScore' => $active['score'],
            'preferredTroops' => troop_names($item['preferredTroops'] ?? []),
            'subAccounts' => $subAccounts,
            'isCaptain' => !empty($item['isCaptain']) || !empty($item['captainGroup']) || !empty($item['captainTeam']),
            'fixedGroup' => clean_text($item['fixedGroup'] ?? ($item['captainGroup'] ?? ''), 20),
            'fixedTeam' => (int)($item['fixedTeam'] ?? ($item['captainTeam'] ?? 0)),
        ];
    }
    return $participants;
}

function member_units($participants) {
    $units = [];
    foreach ($participants as $participant) {
        $members = [$participant];
        foreach ($participant['subAccounts'] as $index => $sub) {
            $members[] = [
                'uid' => $sub['uid'] !== '' ? $sub['uid'] : ($participant['uid'] . '_sub_' . ($index + 1)),
                'name' => $sub['nickname'] !== '' ? $sub['nickname'] : ($participant['name'] . ' 부계'),
                'activeLevel' => $participant['activeLevel'],
                'activeLabel' => $participant['activeLabel'],
                'preferredGroup' => $participant['preferredGroup'],
                'preferredTroops' => $participant['preferredTroops'],
                'isSubAccount' => true,
                'parentUid' => $participant['uid'],
            ];
        }
        $units[] = [
            'main' => $participant,
            'members' => $members,
            'size' => count($members),
            'score' => (int)$participant['activeScore'],
            'preferredGroup' => $participant['preferredGroup'],
            'fixedGroup' => $participant['fixedGroup'],
            'fixedTeam' => (int)$participant['fixedTeam'],
        ];
    }
    return $units;
}

function unit_count($units) {
    $sum = 0;
    foreach ($units as $unit) $sum += $unit['size'];
    return $sum;
}

function build_roster($units, &$warnings) {
    $first = [];
    $second = [];
    foreach ($units as $unit) {
        if ($unit['fixedGroup'] === 'first') $first[] = $unit;
        elseif ($unit['fixedGroup'] === 'second') $second[] = $unit;
        elseif ($unit['preferredGroup'] === 'first') $first[] = $unit;
        else $second[] = $unit;
    }

    usort($second, fn($a, $b) => $b['score'] <=> $a['score']);
    while (unit_count($first) < 40 && count($second)) {
        $found = -1;
        foreach ($second as $i => $unit) {
            if ($unit['fixedGroup'] === '' && unit_count($first) + $unit['size'] <= 40) {
                $found = $i;
                break;
            }
        }
        if ($found < 0) break;
        $first[] = $second[$found];
        array_splice($second, $found, 1);
    }

    usort($first, fn($a, $b) => $a['score'] <=> $b['score']);
    while (unit_count($first) > 40) {
        $found = -1;
        foreach ($first as $i => $unit) {
            if ($unit['fixedGroup'] === '') {
                $found = $i;
                break;
            }
        }
        if ($found < 0) break;
        $second[] = $first[$found];
        array_splice($first, $found, 1);
    }

    $changed = true;
    while (unit_count($first) !== 40 && $changed) {
        $changed = false;
        $current = unit_count($first);
        foreach ($second as $secondIndex => $secondUnit) {
            if ($secondUnit['fixedGroup'] !== '') continue;
            foreach ($first as $firstIndex => $firstUnit) {
                if ($firstUnit['fixedGroup'] !== '') continue;
                $next = $current - $firstUnit['size'] + $secondUnit['size'];
                if (($current < 40 && $next > $current && $next <= 40) ||
                    ($current > 40 && $next < $current && $next >= 40)) {
                    $first[$firstIndex] = $secondUnit;
                    $second[$secondIndex] = $firstUnit;
                    $changed = true;
                    break 2;
                }
            }
        }
    }

    if (unit_count($first) !== 40) $warnings[] = '1군 인원이 ' . unit_count($first) . '명입니다. 1군은 반드시 40명이 필요합니다.';
    if (unit_count($second) < 40) $warnings[] = '2군 인원이 ' . unit_count($second) . '명입니다. 전체 인원 부족으로 남은 인원만 편성했습니다.';
    if (unit_count($second) > 40) $warnings[] = '2군 인원이 ' . unit_count($second) . '명입니다. 2군 최대 40명을 초과했습니다.';
    return [$first, $second];
}

function public_member($member, $unit) {
    return [
        'uid' => $member['uid'],
        'name' => $member['name'],
        'activeLevel' => $member['activeLevel'],
        'activeLabel' => $member['activeLabel'],
        'preferredTroops' => $member['preferredTroops'],
        'preferredGroup' => $member['preferredGroup'],
        'isCaptain' => (($unit['main']['uid'] ?? '') === ($member['uid'] ?? '') && !empty($unit['main']['isCaptain'])),
        'isSubAccount' => !empty($member['isSubAccount']),
        'parentUid' => $member['parentUid'] ?? '',
    ];
}

function make_teams($groupKey, $units, $teamCount, $teamSize, &$warnings) {
    $label = $groupKey === 'first' ? '1군' : '2군';
    $teams = [];
    for ($i = 1; $i <= $teamCount; $i++) {
        $teams[] = ['team' => $i, 'name' => $label . ' ' . $i . '조', 'members' => []];
    }
    usort($units, fn($a, $b) => (($b['fixedTeam'] ? 1 : 0) <=> ($a['fixedTeam'] ? 1 : 0)) ?: ($b['size'] <=> $a['size']) ?: ($b['score'] <=> $a['score']));
    foreach ($units as $unit) {
        $targetIndex = null;
        if ($unit['fixedTeam'] > 0 && $unit['fixedTeam'] <= $teamCount) $targetIndex = $unit['fixedTeam'] - 1;
        if ($targetIndex === null) {
            $best = null;
            $bestRemain = null;
            foreach ($teams as $i => $team) {
                if (count($team['members']) + $unit['size'] > $teamSize) continue;
                $remain = $teamSize - (count($team['members']) + $unit['size']);
                if ($best === null || $remain < $bestRemain) {
                    $best = $i;
                    $bestRemain = $remain;
                }
            }
            $targetIndex = $best;
        }
        if ($targetIndex === null || count($teams[$targetIndex]['members']) + $unit['size'] > $teamSize) {
            $warnings[] = $unit['main']['name'] . ' 본계/부계를 같은 조에 넣을 공간이 부족합니다.';
            continue;
        }
        foreach ($unit['members'] as $member) $teams[$targetIndex]['members'][] = public_member($member, $unit);
    }
    foreach ($teams as $team) {
        if (count($team['members']) !== $teamSize) $warnings[] = $team['name'] . ' 인원이 ' . count($team['members']) . '명입니다. 목표 ' . $teamSize . '명과 차이가 있습니다.';
    }
    return $teams;
}

function deterministic_assignment($participants) {
    $warnings = [];
    [$first, $second] = build_roster(member_units($participants), $warnings);
    return [
        'groups' => [
            'first' => make_teams('first', $first, 4, 10, $warnings),
            'second' => make_teams('second', $second, 2, 20, $warnings),
        ],
        'warnings' => $warnings,
    ];
}

function assignment_uids($assignment) {
    $uids = [];
    foreach (($assignment['groups'] ?? []) as $teams) {
        if (!is_array($teams)) continue;
        foreach ($teams as $team) {
            foreach (($team['members'] ?? []) as $member) {
                if (!empty($member['uid'])) $uids[] = (string)$member['uid'];
            }
        }
    }
    sort($uids);
    return $uids;
}

function validate_assignment($assignment, $draft) {
    return assignment_uids($assignment) === assignment_uids($draft);
}

function public_member_map($draft) {
    $map = [];
    foreach (($draft['groups'] ?? []) as $teams) {
        if (!is_array($teams)) continue;
        foreach ($teams as $team) {
            foreach (($team['members'] ?? []) as $member) {
                if (!empty($member['uid'])) $map[(string)$member['uid']] = $member;
            }
        }
    }
    return $map;
}

function compact_participants($participants) {
    $items = [];
    foreach ($participants as $participant) {
        $members = [[
            'uid' => $participant['uid'],
            'name' => $participant['name'],
            'sub' => false,
        ]];
        foreach (($participant['subAccounts'] ?? []) as $index => $sub) {
            $uid = $sub['uid'] !== '' ? $sub['uid'] : ($participant['uid'] . '_sub_' . ($index + 1));
            $members[] = [
                'uid' => $uid,
                'name' => $sub['nickname'] !== '' ? $sub['nickname'] : ($participant['name'] . ' sub'),
                'sub' => true,
                'parent' => $participant['uid'],
            ];
        }
        $items[] = [
            'members' => $members,
            'want' => $participant['preferredGroup'],
            'active' => $participant['activeLabel'],
            'score' => $participant['activeScore'],
            'troops' => $participant['preferredTroops'],
            'partner' => $participant['preferredPartner'],
            'fixedGroup' => $participant['fixedGroup'],
            'fixedTeam' => $participant['fixedTeam'],
            'captain' => !empty($participant['isCaptain']),
        ];
    }
    return $items;
}

function compact_draft($draft) {
    $groups = [];
    foreach (($draft['groups'] ?? []) as $groupKey => $teams) {
        $groups[$groupKey] = [];
        foreach ($teams as $team) {
            $groups[$groupKey][] = [
                'team' => $team['team'] ?? 0,
                'name' => $team['name'] ?? '',
                'members' => array_values(array_map(fn($member) => $member['uid'] ?? '', $team['members'] ?? [])),
            ];
        }
    }
    return ['groups' => $groups, 'warnings' => $draft['warnings'] ?? []];
}

function member_uid($member) {
    if (is_string($member) || is_numeric($member)) return (string)$member;
    if (is_array($member) && isset($member['uid'])) return (string)$member['uid'];
    return '';
}

function hydrate_assignment($assignment, $draft) {
    $memberMap = public_member_map($draft);
    $groups = ['first' => [], 'second' => []];
    foreach (['first', 'second'] as $groupKey) {
        $teams = $assignment['groups'][$groupKey] ?? [];
        if (!is_array($teams)) $teams = [];
        foreach ($teams as $index => $team) {
            $members = [];
            foreach (($team['members'] ?? []) as $rawMember) {
                $uid = member_uid($rawMember);
                if ($uid !== '' && isset($memberMap[$uid])) $members[] = $memberMap[$uid];
            }
            $groups[$groupKey][] = [
                'team' => (int)($team['team'] ?? ($index + 1)),
                'name' => clean_text($team['name'] ?? (($groupKey === 'first' ? '1군 ' : '2군 ') . ($index + 1) . '조'), 40),
                'members' => $members,
            ];
        }
    }
    return [
        'groups' => $groups,
        'warnings' => isset($assignment['warnings']) && is_array($assignment['warnings']) ? $assignment['warnings'] : [],
    ];
}

function assign_with_openai($participants, $draft) {
    $apiKey = openai_api_key();
    if ($apiKey === '') respond(['ok' => false, 'error' => 'OPENAI_API_KEY is not configured on the server.'], 500);

    $payload = [
        'model' => openai_rank_model(),
        'instructions' => implode("\n", [
            '너는 에이커위키 랭크 조편성 담당자다.',
            '',
            '가장 중요한 목표:',
            '- 1군은 반드시 40명으로 편성한다.',
            '- 1군은 4개 조, 각 조 10명으로 편성한다.',
            '- 전체 인원이 80명보다 적으면 2군은 남은 인원으로 편성한다.',
            '- 2군은 최대 40명까지이며, 부족해도 괜찮다.',
            '- 2군 인원 부족은 오류가 아니라 warnings에만 기록한다.',
            '',
            '편성 규칙:',
            '1. 1군 희망자를 우선 1군에 배치한다.',
            '2. 1군이 40명보다 부족하면 2군 희망자 중 액티브율이 높은 순으로 1군에 승격한다.',
            '3. 1군이 40명을 초과하면 액티브율이 낮은 순으로 2군에 배치한다.',
            '4. 본계/부계는 반드시 같은 조에 배치한다.',
            '5. 본계/부계를 함께 넣으면 조 인원이 초과될 경우, 다른 인원을 이동해서라도 같은 조를 유지한다.',
            '6. 조장은 지정 조에 고정 배치하고 다른 조로 이동하지 않는다.',
            '7. 함께하고 싶은 사람은 같은 조 우선, 불가능하면 같은 군에 배치한다.',
            '8. 액티브 우선순위는 풀참 > 대부분 참여 > 보통 > 가끔 참여 > 미참이다.',
            '9. 탱커 병종(중기, 창방, 망방, 무방, 칼방)은 각 조 약 50%, 공격 병종은 균등 분배한다.',
            '10. 병종 균형보다 1군 40명 완성이 우선이다.',
            '11. 참가자의 uid/name을 바꾸지 않는다.',
            '12. 참가자를 누락하거나 새로 추가하지 않는다.',
            '',
            '출력 규칙:',
            '- 반드시 JSON 객체만 반환한다.',
            '- 설명 문장, 마크다운, 코드블럭을 붙이지 않는다.',
            '- 1군 first는 반드시 총 40명이어야 한다.',
            '- 1군 각 조는 반드시 10명이어야 한다.',
            '- 2군 second는 남은 인원을 배치한다.',
            '- 불가능한 충돌/부족은 warnings에 한국어로 기록한다.',
            '',
            '반환 형식:',
            '{',
            '  "groups": {',
            '    "first": [',
            '      {"team": 1, "name": "1군 1조", "members": []},',
            '      {"team": 2, "name": "1군 2조", "members": []},',
            '      {"team": 3, "name": "1군 3조", "members": []},',
            '      {"team": 4, "name": "1군 4조", "members": []}',
            '    ],',
            '    "second": [',
            '      {"team": 1, "name": "2군 1조", "members": []},',
            '      {"team": 2, "name": "2군 2조", "members": []}',
            '    ]',
            '  },',
            '  "warnings": []',
            '}',
        ]),
        'input' => json_encode(['participants' => $participants, 'draft' => $draft], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        'max_output_tokens' => 4500,
    ];

    $payload['instructions'] = implode("\n", [
        'Acerwiki rank team assignment. Return JSON only.',
        'Hard goals: first=exactly 40, 4 teams x 10. second=remaining members, max 40; shortage is warning only.',
        'Rules: prefer first-want for first; promote second-want by active high if first<40; demote active low if first>40.',
        'Main/sub accounts in one same team. Fixed captains stay in fixed group/team. Partners same team if possible, else same group.',
        'Active: full > mostly > normal > rare > missing. Tank troops: 중기, 창방, 망방, 무방, 칼방 about 50%, but first 40/team size wins.',
        'Do not add/drop/change uids. Use only uid strings or {"uid":"..."} in members.',
        'Every uid from draft.groups first/second must appear exactly once in your output. If unsure, return the draft member uid arrays unchanged.',
        'Second group means all remaining members, not optional members. Do not omit remaining uids even when second has fewer than 40.',
        'Required shape: {"groups":{"first":[{"team":1,"name":"1군 1조","members":["uid"]},{"team":2,"name":"1군 2조","members":[]},{"team":3,"name":"1군 3조","members":[]},{"team":4,"name":"1군 4조","members":[]}],"second":[{"team":1,"name":"2군 1조","members":[]},{"team":2,"name":"2군 2조","members":[]}]},"warnings":[]}',
    ]);
    $payload['input'] = json_encode([
        'participants' => compact_participants($participants),
        'draft' => compact_draft($draft),
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $payload['max_output_tokens'] = 3600;

    [$raw, $status, $requestError] = post_json('https://api.openai.com/v1/responses', [
        'Content-Type: application/json',
        'Authorization: Bearer ' . $apiKey,
    ], $payload, 50);

    if ($raw === false || $requestError !== '') {
        $draft['warnings'][] = 'AI 응답 시간이 길어 서버 기본 조편성 결과를 사용했습니다.';
        return $draft;
    }
    $response = json_decode($raw, true);
    if ($status < 200 || $status >= 300) {
        $message = $response['error']['message'] ?? 'OpenAI API returned an error.';
        $draft['warnings'][] = 'AI 호출 실패: ' . clean_text($message, 180);
        return $draft;
    }

    $assignment = decode_json_object(extract_response_text(is_array($response) ? $response : []));
    if (!is_array($assignment)) {
        $draft['warnings'][] = 'AI 응답 검증에 실패해 서버 기본 조편성 결과를 사용했습니다.';
        return $draft;
    }
    $assignment = hydrate_assignment($assignment, $draft);
    if (!validate_assignment($assignment, $draft)) {
        $draft['warnings'][] = 'AI 응답 검증에 실패해 서버 기본 조편성 결과를 사용했습니다.';
        return $draft;
    }
    return $assignment;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') respond(['ok' => false, 'error' => 'Method not allowed.'], 405);

$action = $_POST['action'] ?? '';
if ($action !== 'assign') respond(['ok' => false, 'error' => 'Unknown request.'], 400);

$requesterRole = clean_text($_POST['requesterRole'] ?? '', 40);
if ($requesterRole !== 'master') respond(['ok' => false, 'error' => 'master 권한만 조편성을 생성할 수 있습니다.'], 403);

$rawParticipants = json_decode((string)($_POST['participants'] ?? '[]'), true);
if (!is_array($rawParticipants)) respond(['ok' => false, 'error' => '참가자 데이터가 올바르지 않습니다.'], 400);

$participants = normalize_participants($rawParticipants);
if (!count($participants)) respond(['ok' => false, 'error' => '참가자 데이터가 없습니다.'], 400);

$draft = deterministic_assignment($participants);
$assignment = assign_with_openai($participants, $draft);
respond(['ok' => true, 'assignment' => $assignment]);
