<?php

if (isset($_SERVER["SCRIPT_FILENAME"]) && realpath((string) $_SERVER["SCRIPT_FILENAME"]) === realpath(__FILE__)) {
    http_response_code(404);
    exit;
}

class ReviewConfigException extends Exception {
}

class ReviewUserException extends Exception {
    public $status;

    public function __construct($message, $status) {
        parent::__construct($message);
        $this->status = (int) $status;
    }
}

function review_normalize_email($email) {
    return strtolower(trim((string) $email));
}

function review_parse_env($text) {
    $out = array();
    $lines = preg_split("/\r\n|\n|\r/", (string) $text);
    if (!is_array($lines)) return $out;
    foreach ($lines as $line) {
        $line = trim($line);
        if ($line === "" || $line[0] === "#") continue;
        $eq = strpos($line, "=");
        if ($eq === false) continue;
        $key = trim(substr($line, 0, $eq));
        $value = trim(substr($line, $eq + 1));
        if ($key === "" || !preg_match('/\A[A-Z0-9_]+\z/', $key)) continue;
        $len = strlen($value);
        if ($len >= 2) {
            $quote = $value[0];
            if (($quote === "\"" || $quote === "'") && $value[$len - 1] === $quote) {
                $value = substr($value, 1, -1);
                if ($quote === "\"") {
                    $value = str_replace(array("\\n", "\\r", "\\t"), array("\n", "\r", "\t"), $value);
                }
            }
        }
        $out[$key] = $value;
    }
    return $out;
}

function review_valid_decision($value) {
    return $value === "수락" || $value === "거절" || $value === "";
}

function review_group_id($key, $character) {
    $key = (string) $key;
    $character = (string) $character;
    $suffix = "_" . $character;
    if ($character === "" || strlen($key) <= strlen($suffix) || substr($key, -strlen($suffix)) !== $suffix) return $key;
    $prefix = substr($key, 0, -strlen($suffix));
    return $prefix === "" ? $key : $prefix;
}

// Classify recorded required review missions, not incidental words in titles,
// offers, memos or unrelated conditions. A numbered official collection uses
// ① (review type) and ④ (writing mission); the other fields are not evidence.
function review_mission_flags($text) {
    $flags = array("blog" => false, "buy" => false, "notBuy" => false, "unclear" => false);
    $text = trim((string) $text);
    if ($text === "") return $flags;
    $token = '(?:(?:(?:네이버\s*)?(?:스마트\s*스토어|스토어)\s*(?:포토\s*)?)?(?:구매\s*평|구매\s*리뷰|구매\s*후기)|(?:네이버\s*)?(?:스마트\s*스토어|스토어)\s*(?:포토\s*)?리뷰)';
    $negative = '(?:필수\s*(?:(?:표시|기재|조건|요구|미션)\s*)?(?:표시\s*)?(?:없(?:음|다|습니다)?|아님|미표시|미기재|미요구)|불필요|비필수|필요\s*없|작성\s*불필요|미션\s*없|제외|선택(?:사항|적)?|옵션|자율|작성하지\s*않|안\s*해도|해도\s*됨|요구\s*없|없(?:음|다|습니다))';
    $unknown = '(?:미확인|미공개|확인\s*(?:필요|불가|예정)|알\s*수\s*없|여부\s*미기재)';
    $parts = preg_split('/[\n\r,;；。.!?·]+/u', $text);
    foreach ($parts as $part) {
        $part = trim($part);
        if ($part === "") continue;
        if (preg_match('/블로그\s*(?:만|\d+\s*(?:건|개|회)|리뷰|후기|글|작성|발행|포스팅|미션|필수|체험단|배송형)(?!\s*(?:선택|불필요|미확인|제외))/u', $part)
            || preg_match('/^(?:네이버\s*)?블로그$/u', $part)
            || preg_match('/블로그\s*(?:[+＋&]|및|와|및\s*스토어|·)\s*.*' . $token . '/u', $part)) {
            $flags["blog"] = true;
        }
        if (!preg_match_all('/' . $token . '/u', $part, $matched, PREG_OFFSET_CAPTURE)) continue;
        foreach ($matched[0] as $i => $hit) {
            $before = substr($part, 0, $hit[1]);
            $afterStart = $hit[1] + strlen($hit[0]);
            $afterEnd = isset($matched[0][$i+1]) ? $matched[0][$i+1][1] : strlen($part);
            $after = substr($part, $afterStart, $afterEnd - $afterStart);
            // Candidate/account annotation is not an additional mission.
            if (preg_match('/^\s*(?:대상\s*)?강도윤\s*만/u', $after)) continue;
            if (preg_match('/^[\s(（]*(?:은|는|이|가|도|를|을)?[\s(（]*(?:\d+\s*(?:건|개|회)\s*)?(?:작성[\s(（]*)?' . $negative . '/u', $after)
                || preg_match('/(?:선택(?:사항|적)?|옵션|자율|비필수|불필요)[\s:：]*$/u', $before)) {
                $flags["notBuy"] = true;
            } elseif (preg_match('/^.{0,20}' . $unknown . '/u', $after)) {
                $flags["unclear"] = true;
            } elseif (preg_match('/^\s*(?:(?:도|을|를|이|가|은|는)\s*)?(?:\d+\s*(?:건|개|회)\s*)?(?:(?:모두|반드시)\s*)?(?:필수|의무|작성|등록|제출|만|\d+\s*(?:건|개|회))/u', $after)
                || preg_match('/^\s*\d+\s*(?:건|개|회)(?:\s|$)/u', $after)
                || preg_match('/(?:필수|반드시|의무)[\s:：]*$/u', $before)
                || preg_match('/^' . $token . '\s*$/u', $part)
                || (preg_match('/블로그\s*(?:[+＋&]|및|와|·)\s*.*$/u', $before) && trim($after) === "")) {
                $flags["buy"] = true;
            } else {
                // A bare mention within prose cannot prove either obligation or
                // exemption. In particular “표시 없음” alone is not blog proof.
                $flags["unclear"] = true;
            }
        }
    }
    return $flags;
}

// ① is the collector's explicit official review-medium/type field. The
// campaign medium can be recorded as a short type label rather than a count:
// "네이버 블로그 제공형", "네이버 블로그 배송 회수형", "레뷰 네이버 블로그".
// Recognize that leading label only in ①, never a title/offer keyword or an
// explicit negation, optional mission, or unconfirmed type.
function review_primary_blog_medium($primary) {
    $primary = trim((string) $primary);
    if (!preg_match('/^(?:(?:레뷰|리뷰노트|리뷰플레이스|스타일씨|리뷰웨이브|리얼리뷰|택배의여왕|디너의여왕|링블|파블로|티블|포블로그|체험인|미블|서울오빠)\s+)?(?:(?:네이버|티스토리)\s*)?블로그(?=$|[\s,.;:·()（）])\s*/u', $primary, $matched)) return "";
    $tail = trim(substr($primary, strlen($matched[0])));
    // Limit to the label's first clause: unrelated account qualification
    // (e.g. address restrictions not disclosed) is not an unknown medium.
    $head = preg_split('/[,.;·。；\n\r]/u', $tail, 2);
    $head = trim($head[0]);
    $head = preg_replace('/^[은는이가]\s*/u', '', $head);
    if (preg_match('/^(?:필수\s*(?:표시|기재|조건|요구)?\s*)?(?:없음|아님|미표시|미기재|불필요|비필수|선택(?:사항|적)?|옵션|자율|제외|금지|필요\s*없)/u', $head)) return "notBlog";
    if (preg_match('/^(?:(?:작성|리뷰|미션|필수|제공형|배송\s*(?:회수형|제품|형)?|방문형)\s*)*(?:여부\s*)?(?:미확인|미공개|확인\s*(?:불가|필요|예정)|알\s*수\s*없)/u', $head)) return "unknown";
    return "blog";
}

function review_classify_mission($row) {
    $condition = isset($row["신청조건"]) ? trim((string) $row["신청조건"]) : "";
    $type = isset($row["유형"]) ? trim((string) $row["유형"]) : "";
    $flags = array("blog" => false, "buy" => false, "notBuy" => false, "unclear" => false);
    $source = $condition;
    $primaryMedium = "";
    $primaryText = "";
    $writingText = "";
    if (preg_match('/①/u', $condition)) {
        $source = "";
        foreach (array("①", "④") as $marker) {
            if (preg_match('/' . $marker . '\s*([^①②③④⑤⑥⑦⑧⑨]*)/u', $condition, $section)) {
                $source .= "\n" . $section[1];
                if ($marker === "①") {
                    $primaryText = $section[1];
                    $primaryMedium = review_primary_blog_medium($primaryText);
                } else $writingText = $section[1];
            }
        }
    }
    $flags = review_mission_flags($source);
    if ($primaryMedium === "blog") $flags["blog"] = true;
    elseif ($primaryMedium === "unknown") $flags["unclear"] = true;
    elseif ($primaryMedium === "notBlog") {
        // A contradictory blog requirement elsewhere calls for review, while
        // a clear purchase-only mission can remain purchase-only.
        $parts = preg_split('/[,.;·。；\n\r]/u', $primaryText, 2);
        $otherBlog = review_mission_flags((isset($parts[1]) ? $parts[1] : "") . "\n" . $writingText);
        if ($otherBlog["blog"]) return "conflict";
        $flags["blog"] = false;
    }
    // Old explicitly typed purchase or blog rows have no numbered mission.
    // A generic delivery, visit or payback type never proves a review type.
    if (preg_match('/^(?:구매평|스토어\s*리뷰)$/u', $type)) $flags["buy"] = true;
    if (preg_match('/^(?:블로그|블로그\s*리뷰)$/u', $type)) $flags["blog"] = true;
    if (preg_match('/^블로그\s*(?:[+＋&·]|및|와)\s*구매평$/u', $type)) {
        $flags["blog"] = true;
        $flags["buy"] = true;
    }
    if ($flags["buy"] && $flags["notBuy"]) return "conflict";
    if ($flags["unclear"]) return "unknown";
    if ($flags["buy"]) return $flags["blog"] ? "mixed" : "purchase";
    if ($flags["blog"]) return "blog";
    return "unknown";
}

function review_group_mission($rows) {
    $kinds = array();
    foreach ($rows as $row) $kinds[review_classify_mission($row)] = true;
    if (isset($kinds["conflict"])) return "conflict";
    $unknown = isset($kinds["unknown"]);
    unset($kinds["unknown"]);
    if (count($kinds) > 1) return "conflict";
    if ($unknown || count($kinds) !== 1) return "unknown";
    return key($kinds);
}

function review_mission_allows_character($mission, $character) {
    if ($mission === "purchase" || $mission === "mixed") return $character === "강도윤";
    if ($mission !== "blog") return false;
    $genders = review_character_gender();
    return isset($genders[$character]);
}

// Same fresh-group classifier is used by both API writers and the read payload.
function review_annotate_campaign_missions($rows) {
    $groups = array();
    foreach ($rows as $row) {
        $id = review_group_id($row["key"], $row["캐릭터"]);
        $groups[$id][] = $row;
    }
    $missions = array();
    foreach ($groups as $id => $group) $missions[$id] = review_group_mission($group);
    foreach ($rows as $i => $row) {
        $rows[$i]["reviewMission"] = $missions[review_group_id($row["key"], $row["캐릭터"])];
    }
    return $rows;
}

function review_single_target($values, $key, $decision) {
    if (!review_valid_decision($decision)) throw new ReviewUserException("결정 값이 올바르지 않습니다.", 400);
    if (!is_array($values) || count($values) === 0 || !review_headers_match($values[0], review_campaign_headers())) {
        throw new ReviewUserException("시트 헤더가 명세와 다릅니다.", 500);
    }
    $headers = array_flip(review_campaign_headers());
    $matches = array();
    $records = array();
    for ($i = 1; $i < count($values); $i++) {
        $raw = $values[$i];
        $id = review_pair_cell($raw, $headers["key"]);
        if ($id === "") continue;
        $record = array();
        foreach (array("key", "캐릭터", "유형", "신청조건", "결정") as $name) {
            $record[$name] = review_pair_cell($raw, $headers[$name]);
        }
        $records[$i + 1] = $record;
        if ($id === $key) $matches[] = $i + 1;
    }
    if (count($matches) === 0) throw new ReviewUserException("해당 key의 캠페인을 찾을 수 없습니다.", 404);
    if (count($matches) > 1) throw new ReviewUserException("같은 key가 여러 행에 있어 쓰지 않았습니다.", 409);
    $target = $records[$matches[0]];
    $id = review_group_id($target["key"], $target["캐릭터"]);
    $group = array();
    foreach ($records as $row) {
        if (review_group_id($row["key"], $row["캐릭터"]) === $id) $group[] = $row;
    }
    $mission = review_group_mission($group);
    if (!review_mission_allows_character($mission, $target["캐릭터"])) {
        // Never create an ineligible decision; a deliberate cancel of an
        // existing incorrect decision is safe and does not change other rows.
        if ($decision === "" && ($target["결정"] === "수락" || $target["결정"] === "거절")) return $matches[0];
        if ($mission === "purchase" || $mission === "mixed") {
            throw new ReviewUserException("구매평 필수 공고는 강도윤만 결정할 수 있습니다.", 409);
        }
        throw new ReviewUserException("작성 유형 또는 신청 자격을 확인할 수 없어 결정을 보류합니다.", 409);
    }
    return $matches[0];
}

function review_pair_key_list($keys) {
    if (!is_array($keys) || array_keys($keys) !== range(0, count($keys) - 1)) {
        throw new ReviewUserException("결정 값이 올바르지 않습니다.", 400);
    }
    if (count($keys) < 2 || count($keys) > 8) {
        throw new ReviewUserException("결정 값이 올바르지 않습니다.", 400);
    }
    $clean = array();
    foreach ($keys as $key) {
        if (!is_string($key) || $key === "" || strlen($key) > 300 || preg_match('/[\x00-\x1F]/', $key)) {
            throw new ReviewUserException("key가 올바르지 않습니다.", 400);
        }
        if (isset($clean[$key])) throw new ReviewUserException("key가 올바르지 않습니다.", 400);
        $clean[$key] = true;
    }
    return array_keys($clean);
}

function review_pair_cell($row, $index) {
    if (!is_array($row) || !isset($row[$index]) || $row[$index] === null) return "";
    return trim((string) $row[$index]);
}

function review_pair_targets($values, $keys, $decision) {
    if (!review_valid_decision($decision)) {
        throw new ReviewUserException("결정 값이 올바르지 않습니다.", 400);
    }
    $keys = review_pair_key_list($keys);
    if (!is_array($values) || count($values) === 0 || !review_headers_match($values[0], review_campaign_headers())) {
        throw new ReviewUserException("시트 헤더가 명세와 다릅니다.", 500);
    }
    $headers = review_campaign_headers();
    $index = array();
    foreach ($headers as $at => $name) $index[$name] = $at;
    $byKey = array();
    $records = array();
    $count = count($values);
    for ($i = 1; $i < $count; $i++) {
        $raw = is_array($values[$i]) ? $values[$i] : array();
        $key = review_pair_cell($raw, $index["key"]);
        if ($key === "") continue;
        $rowNumber = $i + 1;
        if (!isset($byKey[$key])) $byKey[$key] = array();
        $byKey[$key][] = $rowNumber;
        $records[$rowNumber] = array(
            "key" => $key,
            "캐릭터" => review_pair_cell($raw, $index["캐릭터"]),
            "제목" => review_pair_cell($raw, $index["제목"]),
            "유형" => review_pair_cell($raw, $index["유형"]),
            "제공내용" => review_pair_cell($raw, $index["제공내용"]),
            "신청조건" => review_pair_cell($raw, $index["신청조건"]),
            "결정" => review_pair_cell($raw, $index["결정"]),
        );
    }
    $groupId = null;
    foreach ($keys as $key) {
        if (!isset($byKey[$key]) || count($byKey[$key]) !== 1) {
            throw new ReviewUserException("같은 key가 여러 행에 있거나 없습니다.", 409);
        }
        $item = $records[$byKey[$key][0]];
        $id = review_group_id($item["key"], $item["캐릭터"]);
        if ($groupId === null) $groupId = $id;
        if ($id !== $groupId) throw new ReviewUserException("같은 공고의 행만 함께 저장할 수 있습니다.", 409);
    }
    $genders = review_character_gender();
    $groupRows = array();
    $actionable = array();
    foreach ($records as $rowNumber => $item) {
        if (review_group_id($item["key"], $item["캐릭터"]) !== $groupId) continue;
        $groupRows[] = $item;
        $gender = isset($genders[$item["캐릭터"]]) ? $genders[$item["캐릭터"]] : "";
        if ($gender !== "남" && $gender !== "여") continue;
        if (count($byKey[$item["key"]]) !== 1) continue;
        $actionable[] = array(
            "row" => $rowNumber,
            "key" => $item["key"],
            "gender" => $gender,
            "decision" => $item["결정"],
        );
    }
    $mission = review_group_mission($groupRows);
    if ($mission !== "blog") {
        $message = ($mission === "purchase" || $mission === "mixed")
            ? "구매평 공고는 양쪽을 함께 저장하지 않습니다."
            : "작성 유형을 확인할 수 없어 양쪽 결정을 보류합니다.";
        throw new ReviewUserException($message, 409);
    }
    $haveMale = false;
    $haveFemale = false;
    $expected = array();
    $current = null;
    foreach ($actionable as $row) {
        if ($row["gender"] === "남") $haveMale = true;
        if ($row["gender"] === "여") $haveFemale = true;
        $decisionNow = $row["decision"];
        if ($decisionNow !== "" && $decisionNow !== "수락" && $decisionNow !== "거절") {
            throw new ReviewUserException("이미 결정된 행이 있어 함께 저장하지 않았습니다.", 409);
        }
        if ($current === null) $current = $decisionNow;
        if ($decisionNow !== $current || $decisionNow === $decision) {
            throw new ReviewUserException("이미 결정된 행이 있어 함께 저장하지 않았습니다.", 409);
        }
        $expected[$row["key"]] = $row["row"];
    }
    if (!$haveMale || !$haveFemale) {
        throw new ReviewUserException("남·여 행이 모두 있을 때만 함께 저장합니다.", 409);
    }
    if (count($expected) !== count($keys)) {
        throw new ReviewUserException("남·여 행이 요청과 다릅니다.", 409);
    }
    foreach ($keys as $key) {
        if (!isset($expected[$key])) throw new ReviewUserException("남·여 행이 요청과 다릅니다.", 409);
    }
    $targets = array();
    foreach ($actionable as $row) {
        $targets[] = array("row" => $row["row"], "key" => $row["key"], "was" => $row["decision"]);
    }
    usort($targets, function ($left, $right) {
        if ($left["row"] === $right["row"]) return 0;
        return $left["row"] < $right["row"] ? -1 : 1;
    });
    return $targets;
}

function review_pair_previous($targets) {
    $previous = null;
    foreach ($targets as $target) {
        $was = is_array($target) && isset($target["was"]) ? trim((string) $target["was"]) : "";
        if ($was !== "" && $was !== "수락" && $was !== "거절") {
            throw new ReviewUserException("결정 값이 올바르지 않습니다.", 400);
        }
        if ($previous === null) $previous = $was;
        if ($was !== $previous) {
            throw new ReviewUserException("이미 결정된 행이 있어 함께 저장하지 않았습니다.", 409);
        }
    }
    return $previous === null ? "" : $previous;
}

function review_pair_commit($targets, $decision, $write, $read) {
    if (!review_valid_decision($decision)) {
        throw new ReviewUserException("결정 값이 올바르지 않습니다.", 400);
    }
    if (!is_array($targets) || count($targets) < 2) {
        throw new ReviewUserException("남·여 행이 모두 있을 때만 함께 저장합니다.", 409);
    }
    $previous = review_pair_previous($targets);
    $failed = "저장을 확인하지 못했습니다. 새로고침 후 다시 시도해 주세요.";
    try {
        $write($targets, $decision);
    } catch (Exception $error) {
        try { $write($targets, $previous); } catch (Exception $rollback) {}
        throw new ReviewUserException($failed, 502);
    }
    try {
        $seen = $read($targets);
    } catch (Exception $error) {
        try { $write($targets, $previous); } catch (Exception $rollback) {}
        throw new ReviewUserException($failed, 502);
    }
    $ok = is_array($seen) && count($seen) === count($targets);
    if ($ok) {
        $at = 0;
        foreach ($targets as $target) {
            $got = isset($seen[$at]) ? trim((string) $seen[$at]) : "";
            if ($got !== $decision) $ok = false;
            $at++;
        }
    }
    if (!$ok) {
        try { $write($targets, $previous); } catch (Exception $rollback) {}
        throw new ReviewUserException($failed, 502);
    }
    return true;
}

function review_headers_match($actual, $expected) {
    if (!is_array($actual) || !is_array($expected)) return false;
    if (count($actual) < count($expected)) return false;
    $limit = count($expected);
    for ($i = 0; $i < $limit; $i++) {
        if (trim((string) $actual[$i]) !== $expected[$i]) return false;
    }
    return true;
}

function review_sheet_id_ok($id) {
    return is_string($id) && preg_match('/\A[a-zA-Z0-9_-]{20,}\z/', $id) === 1;
}

function review_recruit_word($raw) {
    $text = trim((string) $raw);
    if ($text === "상시" || $text === "종료") return $text;
    return "";
}

function review_parse_kst_date($raw) {
    $raw = trim((string) $raw);
    if ($raw === "") return null;
    if (!preg_match('/\A(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?\z/', $raw, $match)) return null;
    $year = (int) $match[1];
    $month = (int) $match[2];
    $day = (int) $match[3];
    if (!checkdate($month, $day, $year)) return null;
    if (isset($match[4]) && $match[4] !== "") {
        $hour = (int) $match[4];
        $minute = (int) $match[5];
        if ($hour > 23 || $minute > 59) return null;
    }
    return sprintf("%04d-%02d-%02d", $year, $month, $day);
}

function review_day_diff($iso, $today) {
    $tz = new DateTimeZone("Asia/Seoul");
    $target = DateTime::createFromFormat("!Y-m-d", (string) $iso, $tz);
    $base = DateTime::createFromFormat("!Y-m-d", (string) $today, $tz);
    if (!$target || !$base) return null;
    return (int) $base->diff($target)->format("%r%a");
}

function review_dday_label($iso, $today) {
    if ($iso === null || $iso === "") return "";
    $diff = review_day_diff($iso, $today);
    if ($diff === null) return "";
    if ($diff === 0) return "D-Day";
    if ($diff > 0) return "D-" . $diff;
    return "D+" . abs($diff);
}

function review_is_imminent($iso, $today) {
    $diff = review_day_diff($iso, $today);
    return $diff !== null && $diff >= 0 && $diff <= 3;
}

function review_host_blocked($host) {
    $host = strtolower(trim((string) $host, "[]"));
    if ($host === "" || $host === "localhost" || substr($host, -10) === ".localhost") return true;
    if ($host === "0.0.0.0" || $host === "::1" || $host === "127.0.0.1") return true;
    if (filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
        return filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4 | FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false;
    }
    if (filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6)) {
        return filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6 | FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false;
    }
    return false;
}

function review_safe_url($url, $httpsOnly) {
    $url = trim((string) $url);
    if ($url === "" || strlen($url) > 2000) return "";
    if (preg_match('/[\x00-\x20<>\"\'\\\\]/', $url)) return "";
    $pattern = $httpsOnly ? '/\Ahttps:\/\//i' : '/\Ahttps?:\/\//i';
    if (!preg_match($pattern, $url)) return "";
    $parts = parse_url($url);
    if (!is_array($parts) || empty($parts["scheme"]) || empty($parts["host"])) return "";
    if (isset($parts["user"]) || isset($parts["pass"])) return "";
    $scheme = strtolower((string) $parts["scheme"]);
    if ($httpsOnly && $scheme !== "https") return "";
    if (!$httpsOnly && $scheme !== "https" && $scheme !== "http") return "";
    if (review_host_blocked($parts["host"])) return "";
    return $url;
}

function review_path_inside($path, $root) {
    $path = strtolower(str_replace("\\", "/", (string) $path));
    $root = rtrim(strtolower(str_replace("\\", "/", (string) $root)), "/");
    if ($path === "" || $root === "") return false;
    return $path === $root || strpos($path, $root . "/") === 0;
}

function review_oauth_redirect() {
    return "https://nuricarrot.com/review/auth/callback.php";
}

function review_parse_oauth_client($json) {
    if (!is_array($json) || !isset($json["web"]) || !is_array($json["web"])) {
        throw new ReviewConfigException("비밀 파일 내용이 올바르지 않습니다.");
    }
    $web = $json["web"];
    $id = isset($web["client_id"]) ? trim((string) $web["client_id"]) : "";
    $secret = isset($web["client_secret"]) ? (string) $web["client_secret"] : "";
    $uris = isset($web["redirect_uris"]) && is_array($web["redirect_uris"]) ? $web["redirect_uris"] : array();
    if (!preg_match('/\.apps\.googleusercontent\.com\z/', $id) || $secret === "" || strlen($secret) > 512) {
        throw new ReviewConfigException("비밀 파일 내용이 올바르지 않습니다.");
    }
    $clean = array();
    foreach ($uris as $uri) $clean[] = (string) $uri;
    if ($clean !== array(review_oauth_redirect())) {
        throw new ReviewConfigException("OAuth 리디렉션 주소는 운영 주소 하나만 등록하세요.");
    }
    return array("id" => $id, "secret" => $secret);
}

function review_parse_service_account($json, $expectEmail) {
    if (!is_array($json)) {
        throw new ReviewConfigException("비밀 파일 내용이 올바르지 않습니다.");
    }
    $email = isset($json["client_email"]) ? review_normalize_email($json["client_email"]) : "";
    $key = isset($json["private_key"]) ? trim((string) $json["private_key"]) : "";
    if (!preg_match('/\A[a-z0-9._-]+@[a-z0-9.-]+\.iam\.gserviceaccount\.com\z/', $email)) {
        throw new ReviewConfigException("비밀 파일 내용이 올바르지 않습니다.");
    }
    if (strpos($key, "-----BEGIN PRIVATE KEY-----") !== 0 || strpos($key, "-----END PRIVATE KEY-----") === false) {
        throw new ReviewConfigException("비밀 파일 내용이 올바르지 않습니다.");
    }
    if (review_normalize_email($expectEmail) !== $email) {
        throw new ReviewConfigException("서비스 계정 이메일이 설정과 다릅니다.");
    }
    return array("email" => $email, "key" => $key);
}

function review_campaign_headers() {
    return array("key", "플랫폼", "캐릭터", "제목", "유형", "모집마감", "발표일", "제공내용", "신청조건", "대표사진", "링크", "수집일", "결정");
}

function review_status_headers() {
    return array("key", "캐릭터", "신청일시", "상태", "상태확인일", "리뷰마감", "메모");
}

function review_b64url($raw) {
    return rtrim(strtr(base64_encode($raw), "+/", "-_"), "=");
}

function review_character_gender() {
    return array(
        "나누리" => "여",
        "이다영" => "여",
        "강도윤" => "남",
        "박진영" => "남",
        "지니박" => "남",
        "스텔라" => "여",
    );
}

function review_characters() {
    return array_keys(review_character_gender());
}

function review_unknown_gender_warning($names) {
    $known = review_character_gender();
    $missing = array();
    foreach ($names as $name) {
        $name = trim((string) $name);
        if ($name === "" || isset($known[$name]) || isset($missing[$name])) continue;
        $missing[$name] = true;
    }
    if (!$missing) return "";
    return "성별을 알 수 없는 캐릭터가 있습니다: " . implode(", ", array_keys($missing));
}

function review_types() {
    return array("배송형", "방문형", "구매평", "기자단", "기타");
}

function review_statuses() {
    return array("대기", "승인", "검수중", "리뷰완료", "반려", "마감", "실패");
}
