<?php

if (isset($_SERVER["SCRIPT_FILENAME"]) && realpath((string) $_SERVER["SCRIPT_FILENAME"]) === realpath(__FILE__)) {
    http_response_code(404);
    exit;
}

require_once __DIR__ . "/auth.php";
require_once __DIR__ . "/terms.php";

function review_cache_file($name) {
    return review_state_dir() . DIRECTORY_SEPARATOR . $name;
}

function review_sheets_token($config) {
    $file = review_cache_file("sa-token.json");
    $cached = review_read_cache_json($file);
    if (is_array($cached) && isset($cached["token"], $cached["exp"]) && (int) $cached["exp"] > time() + 60) {
        return (string) $cached["token"];
    }
    if (!function_exists("openssl_sign")) {
        throw new ReviewConfigException("서버에 openssl이 필요합니다.");
    }
    $now = time();
    $header = review_b64url(json_encode(array("alg" => "RS256", "typ" => "JWT")));
    $claim = review_b64url(json_encode(array(
        "iss" => $config["sa"]["email"],
        "scope" => "https://www.googleapis.com/auth/spreadsheets",
        "aud" => "https://oauth2.googleapis.com/token",
        "iat" => $now - 30,
        "exp" => $now + 3600,
    )));
    $input = $header . "." . $claim;
    $signature = "";
    $ok = openssl_sign($input, $signature, $config["sa"]["key"], OPENSSL_ALGO_SHA256);
    if (!$ok) {
        error_log("review sa sign failed");
        throw new ReviewConfigException("비밀 파일 내용이 올바르지 않습니다.");
    }
    $assertion = $input . "." . review_b64url($signature);
    $body = http_build_query(array(
        "grant_type" => "urn:ietf:params:oauth:grant-type:jwt-bearer",
        "assertion" => $assertion,
    ), "", "&", PHP_QUERY_RFC3986);
    $result = review_google_json("POST", "https://oauth2.googleapis.com/token", array(
        "Content-Type: application/x-www-form-urlencoded",
    ), $body);
    if (empty($result["access_token"]) || !is_string($result["access_token"])) {
        throw new ReviewUserException("시트에 연결하지 못했습니다.", 502);
    }
    $expires = isset($result["expires_in"]) ? (int) $result["expires_in"] : 3600;
    review_write_cache_json($file, array(
        "token" => $result["access_token"],
        "exp" => time() + max(60, $expires),
    ));
    return $result["access_token"];
}

function review_google_json($method, $url, $headers, $body) {
    $attempt = 0;
    while ($attempt < 4) {
        $attempt++;
        $result = review_http($method, $url, $headers, $body);
        $code = (int) $result["code"];
        if ($code >= 200 && $code < 300) {
            if ($result["body"] === "") return array();
            $json = json_decode($result["body"], true);
            if (!is_array($json)) throw new ReviewUserException("시트 응답을 읽지 못했습니다.", 502);
            return $json;
        }
        $retry = ($code === 429 || $code >= 500 || $code === 0) && $attempt < 4;
        if ($retry) {
            usleep((int) min(2000000, pow(2, $attempt - 1) * 500000));
            continue;
        }
        error_log("review sheets http " . $code);
        if ($code === 401 || $code === 403) {
            throw new ReviewUserException("시트 공유를 확인하세요.", 403);
        }
        if ($code === 404) throw new ReviewUserException("시트를 찾을 수 없습니다.", 404);
        throw new ReviewUserException("시트를 읽지 못했습니다.", 502);
    }
    throw new ReviewUserException("시트를 읽지 못했습니다.", 502);
}

function review_sheet_get($config, $ranges) {
    $token = review_sheets_token($config);
    $parts = array(
        "valueRenderOption=FORMATTED_VALUE",
        "dateTimeRenderOption=FORMATTED_STRING",
    );
    foreach ($ranges as $range) $parts[] = "ranges=" . rawurlencode($range);
    $url = "https://sheets.googleapis.com/v4/spreadsheets/" . rawurlencode($config["sheet"]) . "/values:batchGet?" . implode("&", $parts);
    return review_google_json("GET", $url, array("Authorization: Bearer " . $token), "");
}

function review_cell($row, $index) {
    if (!is_array($row) || !isset($row[$index]) || $row[$index] === null) return "";
    return trim((string) $row[$index]);
}

function review_objects_from_values($values, $headers) {
    if (!is_array($values) || count($values) === 0) {
        return array("rows" => array(), "blank" => 0, "header" => true);
    }
    if (!review_headers_match($values[0], $headers)) {
        throw new ReviewUserException("시트 헤더가 명세와 다릅니다.", 500);
    }
    $rows = array();
    $blank = 0;
    $count = count($values);
    for ($i = 1; $i < $count; $i++) {
        $raw = is_array($values[$i]) ? $values[$i] : array();
        $item = array();
        $width = count($headers);
        $empty = true;
        for ($c = 0; $c < $width; $c++) {
            $item[$headers[$c]] = review_cell($raw, $c);
            if ($item[$headers[$c]] !== "") $empty = false;
        }
        if ($empty) continue;
        if ($item["key"] === "") {
            $blank++;
            continue;
        }
        $rows[] = $item;
    }
    return array("rows" => $rows, "blank" => $blank, "header" => true);
}

function review_mark_duplicates(&$rows) {
    $counts = array();
    foreach ($rows as $row) {
        $key = $row["key"];
        if (!isset($counts[$key])) $counts[$key] = 0;
        $counts[$key]++;
    }
    foreach ($rows as $index => $row) {
        $rows[$index]["중복"] = $counts[$row["key"]] > 1;
    }
}

// A missing recruitment deadline is only intentional when the collection note
// explicitly records official recruitment/eligibility evidence. Never infer
// it from the collection date, announcement date, or review submission date.
function review_recruit_deadline_notice($row) {
    $raw = isset($row["모집마감"]) ? trim((string) $row["모집마감"]) : "";
    if ($raw !== "") return "";
    $note = isset($row["신청조건"]) ? trim((string) $row["신청조건"]) : "";
    // Preferred collection note for future rows: "공식 모집마감 미공개(YYYY-MM-DD)"
    // or "공식 실시간 모집(YYYY-MM-DD)". The date is the verification date,
    // not a deadline. Keep the separate recruitment deadline cell blank.
    if (preg_match('/(?:^|[;\n])\s*(?:기록:\s*)?공식\s*(모집\s*(?:신청\s*)?마감(?:일)?\s*(?:미표시|미공개|미기재)|실시간\s*모집)\s*\((\d{4}-\d{2}-\d{2})\)(?=\s*[;,.·]|\s*$)/u', $note, $explicit)
        && review_parse_kst_date($explicit[2]) !== null) {
        return strpos($explicit[1], "실시간") !== false ? "실시간 모집" : "마감 미공개";
    }
    // Keep evidence scoped to the official recruitment check and its date.
    // A separate review deadline, an unanswered question, or arbitrary
    // missing text is not evidence of a non-disclosed recruitment deadline.
    if (!preg_match('/(?:^|[;\n])\s*(?:기록:\s*)?공식\s*(?:모집\s*중|모집\s*화면|실시간\s*모집)\s*(?:·|및|,)?\s*신청\s*버튼\s*확인\s*\((?:\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2})\)(?=\s*[.;,]|$)/u', $note, $matched, PREG_OFFSET_CAPTURE)) return "";
    $after = substr($note, $matched[0][1] + strlen($matched[0][0]));
    if (!preg_match('/^\s*[.;,]\s*(?:(?:모집|신청)\s*)?마감(?:일)?\s*(?:미표시|미공개|미기재)(?=\s*[;,.·]|$)/u', $after)) return "";
    return strpos($matched[0][0], "실시간") !== false ? "실시간 모집" : "마감 미공개";
}

function review_present_campaigns($rows, $today) {
    review_mark_duplicates($rows);
    $out = array();
    foreach ($rows as $row) {
        $word = review_recruit_word($row["모집마감"]);
        $deadline = $word === "" ? review_parse_kst_date($row["모집마감"]) : null;
        $collected = review_parse_kst_date($row["수집일"]);
        $past = $word === "종료";
        if (!$past && $deadline) $past = review_day_diff($deadline, $today) < 0;
        $out[] = array(
            "key" => $row["key"],
            "플랫폼" => $row["플랫폼"],
            "캐릭터" => $row["캐릭터"],
            "제목" => $row["제목"],
            "유형" => $row["유형"],
            "모집마감" => $word !== "" ? $word : $row["모집마감"],
            "모집마감일" => $deadline ? $deadline : "",
            "모집마감상태" => review_recruit_deadline_notice($row),
            "디데이" => review_dday_label($deadline, $today),
            "마감지남" => $past,
            "임박" => $deadline ? review_is_imminent($deadline, $today) : false,
            "발표일" => $row["발표일"],
            "제공내용" => $row["제공내용"],
            "신청조건" => $row["신청조건"],
            "대표사진" => review_safe_url($row["대표사진"], true),
            "링크" => review_safe_url($row["링크"], false),
            "수집일" => $row["수집일"],
            "수집일순" => $collected ? $collected : "",
            "결정" => $row["결정"],
            "중복" => $row["중복"],
        );
    }
    return $out;
}

function review_present_applications($rows, $campaigns, $today) {
    review_mark_duplicates($rows);
    $byKey = array();
    foreach ($campaigns as $campaign) {
        if (!isset($byKey[$campaign["key"]])) $byKey[$campaign["key"]] = $campaign;
    }
    $out = array();
    foreach ($rows as $row) {
        $linked = isset($byKey[$row["key"]]) ? $byKey[$row["key"]] : null;
        $reviewDate = review_parse_kst_date($row["리뷰마감"]);
        $out[] = array(
            "key" => $row["key"],
            "캐릭터" => $row["캐릭터"],
            "신청일시" => $row["신청일시"],
            "상태" => $row["상태"],
            "상태확인일" => $row["상태확인일"],
            "리뷰마감" => $row["리뷰마감"],
            "리뷰마감일" => $reviewDate ? $reviewDate : "",
            "리뷰디데이" => review_dday_label($reviewDate, $today),
            "메모" => $row["메모"],
            "중복" => !empty($row["중복"]) || ($linked && !empty($linked["중복"])),
            "캠페인없음" => $linked === null,
            "제목" => $linked ? $linked["제목"] : "",
            "플랫폼" => $linked ? $linked["플랫폼"] : "",
            "대표사진" => $linked ? $linked["대표사진"] : "",
            "링크" => $linked ? $linked["링크"] : "",
            "결정" => $linked ? $linked["결정"] : "",
        );
    }
    return $out;
}

function review_warning_keys($keys) {
    $shown = array_slice($keys, 0, 8);
    $text = implode(", ", $shown);
    $extra = count($keys) - count($shown);
    if ($extra > 0) $text .= " 외 " . $extra . "개";
    return $text;
}

function review_sheet_link_warnings($applications) {
    $keys = array();
    foreach ($applications as $row) {
        if (empty($row["캠페인없음"])) continue;
        $key = isset($row["key"]) ? (string) $row["key"] : "";
        if ($key === "" || isset($keys[$key])) continue;
        $keys[$key] = true;
    }
    if (!$keys) return array();
    $list = array_keys($keys);
    return array("신청현황에만 있고 캠페인에 같은 key가 없습니다. " . count($list) . "개: " . review_warning_keys($list));
}

function review_bad_date_keys($rows, $field) {
    $keys = array();
    foreach ($rows as $row) {
        $raw = isset($row[$field]) ? $row[$field] : "";
        if (review_parse_kst_date($raw) !== null) continue;
        $key = isset($row["key"]) ? (string) $row["key"] : "";
        if ($key === "" || isset($keys[$key])) continue;
        $keys[$key] = true;
    }
    return array_keys($keys);
}

function review_date_unusable($raw, $emptyCounts) {
    $trimmed = trim((string) $raw);
    if ($trimmed === "") return $emptyCounts;
    return review_parse_kst_date($trimmed) === null;
}

function review_collected_is_old($raw, $today) {
    $iso = review_parse_kst_date($raw);
    if ($iso === null) return false;
    $diff = review_day_diff($iso, $today);
    return $diff !== null && $diff < -7;
}

function review_key_with_collected($key, $collected) {
    $iso = review_parse_kst_date($collected);
    if ($iso === null) return $key;
    return $key . "(" . substr($iso, 5, 2) . "/" . substr($iso, 8, 2) . ")";
}

function review_sheet_date_warnings($campaigns, $applications, $today = "") {
    $applied = array();
    foreach ($applications as $row) {
        $key = isset($row["key"]) ? (string) $row["key"] : "";
        if ($key !== "") $applied[$key] = true;
    }
    $recruit = array();
    foreach ($campaigns as $row) {
        $decision = isset($row["결정"]) ? trim((string) $row["결정"]) : "";
        if ($decision !== "수락") continue;
        $key = isset($row["key"]) ? (string) $row["key"] : "";
        if ($key === "" || isset($applied[$key]) || isset($recruit[$key])) continue;
        $raw = isset($row["모집마감"]) ? $row["모집마감"] : "";
        $collected = isset($row["수집일"]) ? $row["수집일"] : "";
        if (trim((string) $raw) === "") {
            if (review_recruit_deadline_notice($row) !== "" || review_collected_is_old($collected, $today)) continue;
        } elseif (review_recruit_word($raw) !== "" || review_parse_kst_date($raw) !== null) {
            continue;
        }
        $recruit[$key] = review_key_with_collected($key, $collected);
    }
    $appliedAt = array();
    $reviewDue = array();
    foreach ($applications as $row) {
        $key = isset($row["key"]) ? (string) $row["key"] : "";
        if ($key === "") continue;
        $appliedRaw = isset($row["신청일시"]) ? $row["신청일시"] : "";
        if (!isset($appliedAt[$key]) && review_date_unusable($appliedRaw, false)) $appliedAt[$key] = true;
        $status = isset($row["상태"]) ? preg_replace('/\s+/u', '', trim((string) $row["상태"])) : "";
        if ($status !== "승인" && $status !== "검수중") continue;
        if (isset($reviewDue[$key])) continue;
        $dueRaw = isset($row["리뷰마감"]) ? $row["리뷰마감"] : "";
        if (!review_date_unusable($dueRaw, true)) continue;
        $reviewDue[$key] = true;
    }
    $warnings = array();
    if ($recruit) {
        $list = array_values($recruit);
        $warnings[] = "캠페인 모집마감: 비어 있거나 YYYY-MM-DD가 아닌 key " . count($list) . "개: " . review_warning_keys($list);
    }
    if ($appliedAt) {
        $list = array_keys($appliedAt);
        $warnings[] = "신청현황 신청일시: YYYY-MM-DD가 아닌 key " . count($list) . "개: " . review_warning_keys($list);
    }
    if ($reviewDue) {
        $list = array_keys($reviewDue);
        $warnings[] = "신청현황 리뷰마감: 비어 있거나 YYYY-MM-DD가 아닌 key " . count($list) . "개: " . review_warning_keys($list);
    }
    return $warnings;
}

function review_read_all($refresh) {
    $config = review_config();
    $cache = review_cache_file("sheet-cache.json");
    if (!$refresh) {
        $saved = review_read_cache_json($cache);
        if (is_array($saved) && isset($saved["at"], $saved["payload"]) && (int) $saved["at"] > time() - 45 && is_array($saved["payload"])) {
            $cached = $saved["payload"];
            $cached["genders"] = review_character_gender();
            review_terms_attach($cached["campaigns"], review_terms_latest(review_terms_path($config["sheet"])));
            return $cached;
        }
    }
    $data = review_sheet_get($config, array("'캠페인'!A:M", "'신청현황'!A:G"));
    $ranges = isset($data["valueRanges"]) && is_array($data["valueRanges"]) ? $data["valueRanges"] : array();
    $campaignValues = isset($ranges[0]["values"]) && is_array($ranges[0]["values"]) ? $ranges[0]["values"] : array();
    $statusValues = isset($ranges[1]["values"]) && is_array($ranges[1]["values"]) ? $ranges[1]["values"] : array();
    $campaigns = review_objects_from_values($campaignValues, review_campaign_headers());
    $statuses = review_objects_from_values($statusValues, review_status_headers());
    $today = (new DateTime("now", new DateTimeZone("Asia/Seoul")))->format("Y-m-d");
    $campaignRows = review_present_campaigns($campaigns["rows"], $today);
    $applicationRows = review_present_applications($statuses["rows"], $campaignRows, $today);
    $warnings = array();
    if ($campaigns["blank"] > 0) $warnings[] = "캠페인에 key가 비어 있는 행이 " . $campaigns["blank"] . "개 있습니다.";
    if ($statuses["blank"] > 0) $warnings[] = "신청현황에 key가 비어 있는 행이 " . $statuses["blank"] . "개 있습니다.";
    $warnings = array_merge($warnings, review_sheet_link_warnings($applicationRows));
    $warnings = array_merge($warnings, review_sheet_date_warnings($campaigns["rows"], $statuses["rows"], $today));
    $genderNames = array();
    foreach ($campaignRows as $row) {
        if (isset($row["캐릭터"])) $genderNames[] = $row["캐릭터"];
    }
    foreach ($statuses["rows"] as $row) {
        if (isset($row["캐릭터"])) $genderNames[] = $row["캐릭터"];
    }
    $genderWarning = review_unknown_gender_warning($genderNames);
    if ($genderWarning !== "") $warnings[] = $genderWarning;
    $loose = review_loose_secret_warning();
    if ($loose !== "") $warnings[] = $loose;
    $payload = array(
        "ok" => true,
        "fetchedAt" => (new DateTime("now", new DateTimeZone("Asia/Seoul")))->format("Y-m-d H:i"),
        "warnings" => $warnings,
        "genders" => review_character_gender(),
        "campaigns" => $campaignRows,
        "applications" => $applicationRows,
    );
    review_write_cache_json($cache, array("at" => time(), "payload" => $payload));
    review_terms_attach($payload["campaigns"], review_terms_latest(review_terms_path($config["sheet"])));
    return $payload;
}

function review_clear_sheet_cache() {
    $cache = review_cache_file("sheet-cache.json");
    if (is_file($cache)) @unlink($cache);
}

function review_pair_batch_write($config, $token, $targets, $decision) {
    $data = array();
    foreach ($targets as $target) {
        $range = "'캠페인'!M" . $target["row"];
        $data[] = array("range" => $range, "values" => array(array($decision)));
    }
    $url = "https://sheets.googleapis.com/v4/spreadsheets/" . rawurlencode($config["sheet"]) . "/values:batchUpdate";
    review_google_json("POST", $url, array(
        "Authorization: Bearer " . $token,
        "Content-Type: application/json",
    ), json_encode(array("valueInputOption" => "USER_ENTERED", "data" => $data)));
}

function review_pair_batch_read($config, $targets) {
    $ranges = array();
    foreach ($targets as $target) $ranges[] = "'캠페인'!M" . $target["row"];
    $data = review_sheet_get($config, $ranges);
    $found = isset($data["valueRanges"]) && is_array($data["valueRanges"]) ? $data["valueRanges"] : array();
    $out = array();
    foreach ($targets as $at => $target) {
        $value = "";
        if (isset($found[$at]["values"][0][0])) $value = trim((string) $found[$at]["values"][0][0]);
        $out[] = $value;
    }
    return $out;
}

function review_save_targets($config, $token, $values, $targets, $decision, $versions) {
    try {
        $records = review_terms_prepare($values, $targets, $decision, $versions);
        return review_terms_commit(review_terms_path($config["sheet"]), $records, function () use ($config, $token, $targets, $decision) {
            $write = function ($rows, $value) use ($config, $token) {
                review_pair_batch_write($config, $token, $rows, $value);
            };
            $read = function ($rows) use ($config) {
                return review_pair_batch_read($config, $rows);
            };
            if (count($targets) > 1) {
                review_pair_commit($targets, $decision, $write, $read);
            } else {
                $write($targets, $decision);
                if ($read($targets) !== array($decision)) review_terms_error();
            }
        });
    } finally {
        review_clear_sheet_cache();
    }
}

function review_update_pair_decision($keys, $decision, $versions) {
    $keys = review_pair_key_list($keys);
    if (!review_valid_decision($decision)) {
        throw new ReviewUserException("결정 값이 올바르지 않습니다.", 400);
    }
    $config = review_config();
    $lockPath = review_cache_file("decision.lock");
    $lock = @fopen($lockPath, "c");
    if (!$lock) throw new ReviewUserException("지금은 결정을 저장하지 못했습니다.", 503);
    if (!flock($lock, LOCK_EX)) review_terms_error();
    try {
        $token = review_sheets_token($config);
        $url = "https://sheets.googleapis.com/v4/spreadsheets/" . rawurlencode($config["sheet"]) . "/values/" . rawurlencode("'캠페인'!A:M") . "?valueRenderOption=FORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING";
        $current = review_google_json("GET", $url, array("Authorization: Bearer " . $token), "");
        $values = isset($current["values"]) && is_array($current["values"]) ? $current["values"] : array();
        $targets = review_pair_targets($values, $keys, $decision);
        $records = review_save_targets($config, $token, $values, $targets, $decision, $versions);
        $saved = array();
        foreach ($targets as $target) $saved[] = $target["key"];
        return array("ok" => true, "keys" => $saved, "decision" => $decision, "records" => $records);
    } finally {
        flock($lock, LOCK_UN);
        fclose($lock);
    }
}

function review_update_decision($key, $decision, $versions) {
    if (!is_string($key) || $key === "" || strlen($key) > 300 || preg_match('/[\x00-\x1F]/', $key)) {
        throw new ReviewUserException("key가 올바르지 않습니다.", 400);
    }
    if (!review_valid_decision($decision)) {
        throw new ReviewUserException("결정 값이 올바르지 않습니다.", 400);
    }
    $config = review_config();
    $lockPath = review_cache_file("decision.lock");
    $lock = @fopen($lockPath, "c");
    if (!$lock) throw new ReviewUserException("지금은 결정을 저장하지 못했습니다.", 503);
    if (!flock($lock, LOCK_EX)) review_terms_error();
    try {
        $token = review_sheets_token($config);
        $url = "https://sheets.googleapis.com/v4/spreadsheets/" . rawurlencode($config["sheet"]) . "/values/" . rawurlencode("'캠페인'!A:M") . "?valueRenderOption=FORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING";
        $current = review_google_json("GET", $url, array("Authorization: Bearer " . $token), "");
        $values = isset($current["values"]) && is_array($current["values"]) ? $current["values"] : array();
        if (count($values) === 0 || !review_headers_match($values[0], review_campaign_headers())) {
            throw new ReviewUserException("시트 헤더가 명세와 다릅니다.", 500);
        }
        $matches = array();
        $count = count($values);
        for ($i = 1; $i < $count; $i++) {
            if (review_cell($values[$i], 0) === $key) $matches[] = $i + 1;
        }
        if (count($matches) === 0) throw new ReviewUserException("해당 key의 캠페인을 찾을 수 없습니다.", 404);
        if (count($matches) > 1) throw new ReviewUserException("같은 key가 여러 행에 있어 쓰지 않았습니다.", 409);
        $targets = array(array("row" => $matches[0], "key" => $key));
        $records = review_save_targets($config, $token, $values, $targets, $decision, $versions);
        return array("ok" => true, "key" => $key, "decision" => $decision, "records" => $records);
    } finally {
        flock($lock, LOCK_UN);
        fclose($lock);
    }
}

function review_read_cache_json($file) {
    if (!is_file($file)) return null;
    $text = @file_get_contents($file);
    if ($text === false || $text === "") return null;
    $json = json_decode($text, true);
    return is_array($json) ? $json : null;
}

function review_write_cache_json($file, $payload) {
    $flags = JSON_UNESCAPED_UNICODE;
    if (defined("JSON_INVALID_UTF8_SUBSTITUTE")) $flags |= JSON_INVALID_UTF8_SUBSTITUTE;
    $json = json_encode($payload, $flags);
    if ($json === false) return;
    $tmp = $file . ".tmp";
    if (@file_put_contents($tmp, $json, LOCK_EX) === false) return;
    @chmod($tmp, 0600);
    @rename($tmp, $file);
    @chmod($file, 0600);
}
