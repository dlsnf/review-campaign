<?php

require_once dirname(__DIR__) . "/lib/auth.php";

try {
    review_boot();
    review_finish_login();
} catch (ReviewConfigException $error) {
    review_show_config_error($error);
} catch (Exception $error) {
    error_log("review callback");
    header("Location: " . review_base_path() . "login.php?e=failed", true, 302);
    exit;
}
