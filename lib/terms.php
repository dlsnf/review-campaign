<?php

// Canonical values are exactly the trimmed, formatted strings sent to the card.
function review_terms_version($row) {
    return hash("sha256", json_encode(array($row["key"], $row["캐릭터"], $row["제공내용"], $row["신청조건"])));
}

function review_terms_prepare($values, $targets, $decision, $versions) {
    $records = array();
    foreach ($targets as $target) {
        $raw = $values[$target["row"] - 1];
        $row = array();
        foreach (review_campaign_headers() as $i => $field) $row[$field] = review_cell($raw, $i);
        $key = $row["key"];
        $record = array("key" => $key, "decision" => $decision);
        if ($decision === "수락") {
            if ($row["결정"] === "수락" || !is_array($versions) || !isset($versions[$key])
                || $versions[$key] !== review_terms_version($row)) {
                throw new ReviewUserException("조건 또는 결정이 달라졌습니다. 새로고침 후 다시 확인해 주세요.", 409);
            }
            $record["character"] = $row["캐릭터"];
            $record["offer"] = $row["제공내용"];
            $record["condition"] = $row["신청조건"];
        }
        $records[] = $record;
    }
    return $records;
}

function review_terms_path($sheet) {
    $dir = review_env_value("REVIEW_TERMS_DIR");
    $real = $dir === "" ? false : realpath($dir);
    $web = !empty($_SERVER["DOCUMENT_ROOT"]) ? realpath($_SERVER["DOCUMENT_ROOT"]) : false;
    if (!$real || !is_dir($real) || ($web && review_path_inside($real, $web)) || review_path_inside($real, realpath(review_app_root()))
        || (fileperms($real) & 0077) !== 0 || !is_writable($real)) {
        throw new ReviewConfigException("웹 루트 밖의 전용 REVIEW_TERMS_DIR (0700)을 확인해 주세요.");
    }
    return $real . DIRECTORY_SEPARATOR . hash("sha256", $sheet) . ".sqlite";
}

function review_terms_error() {
    throw new ReviewUserException("수락 기록을 확인하지 못했습니다. 새로고침 후 결정과 기록을 확인하세요.", 503);
}

function review_terms_db($path) {
    if (!class_exists("PDO") || !in_array("sqlite", PDO::getAvailableDrivers(), true)) {
        throw new ReviewConfigException("PDO SQLite 확장이 필요합니다.");
    }
    $db = new PDO("sqlite:" . $path, null, null, array(PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION));
    $db->exec("CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY, row_key TEXT NOT NULL, stage TEXT NOT NULL,
        decision TEXT NOT NULL, recorded TEXT NOT NULL, snapshot TEXT NOT NULL
    )");
    $db->exec("CREATE INDEX IF NOT EXISTS by_row ON events(row_key, id)");
    return $db;
}

function review_terms_append($db, $stage, $rows) {
    $at = gmdate("c");
    $db->beginTransaction();
    try {
        $insert = $db->prepare("INSERT INTO events(row_key,stage,decision,recorded,snapshot) VALUES (?,?,?,?,?)");
        foreach ($rows as $row) {
            $snapshot = json_encode($row, JSON_UNESCAPED_UNICODE);
            if ($snapshot === false) review_terms_error();
            $insert->execute(array($row["key"], $stage, $row["decision"], $at, $snapshot));
        }
        $db->commit();
    } catch (Exception $error) {
        if ($db->inTransaction()) $db->rollBack();
        throw $error;
    }
    return $at;
}

function review_terms_latest($path) {
    $db = review_terms_db($path);
    $latest = array();
    $query = $db->query("SELECT row_key, recorded, snapshot FROM events
        WHERE id IN (SELECT MAX(id) FROM events GROUP BY row_key)
        AND stage = 'confirmed' AND decision = '수락'");
    while ($event = $query->fetch(PDO::FETCH_ASSOC)) {
        $row = json_decode($event["snapshot"], true);
        if (!isset($row["key"], $row["offer"], $row["condition"], $row["character"])
            || $row["key"] !== $event["row_key"]) review_terms_error();
        $row["at"] = $event["recorded"];
        $latest[$row["key"]] = $row;
    }
    return $latest;
}

// Caller holds decision.lock. An ambiguous Sheets response must never revive an older acceptance.
function review_terms_commit($path, $rows, $write) {
    $db = review_terms_db($path);
    review_terms_append($db, "pending", $rows);
    $write();
    $at = review_terms_append($db, "confirmed", $rows);
    foreach ($rows as &$row) $row["at"] = $at;
    return $rows;
}

function review_terms_attach(&$campaigns, $latest) {
    foreach ($campaigns as &$row) {
        $row["termsVersion"] = review_terms_version($row);
        $row["acceptedTerms"] = null;
        if ($row["결정"] !== "수락" || $row["중복"] || !isset($latest[$row["key"]])) continue;
        $saved = $latest[$row["key"]];
        if ($saved["character"] === $row["캐릭터"]) $row["acceptedTerms"] = $saved;
    }
}
