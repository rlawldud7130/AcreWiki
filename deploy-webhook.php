<?php
$secret = "sadflsadfjlsadksdslfnlbbglkl32o43jk";

$payload = file_get_contents("php://input");
$signature = $_SERVER["HTTP_X_HUB_SIGNATURE_256"] ?? "";

$hash = "sha256=" . hash_hmac("sha256", $payload, $secret);

if (!hash_equals($hash, $signature)) {
    http_response_code(403);
    echo "Forbidden";
    exit;
}

shell_exec("/bin/sh /volume1/web/deploy.sh > /volume1/web/deploy.log 2>&1 &");

echo "Deploy started";