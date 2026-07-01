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

header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');
header('X-Frame-Options: DENY');
header('X-Content-Type-Options: nosniff');

$error = '';
$now = time();
$lockedUntil = (int)($_SESSION['roster_locked_until'] ?? 0);

if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['password'])) {
    if ($lockedUntil > $now) {
        $error = 'Please try again shortly.';
    } elseif (hash_equals('0525', (string)$_POST['password'])) {
        session_regenerate_id(true);
        $_SESSION['roster_authenticated'] = true;
        $_SESSION['roster_failures'] = 0;
        unset($_SESSION['roster_locked_until']);
        header('Location: ./');
        exit;
    } else {
        $failures = (int)($_SESSION['roster_failures'] ?? 0) + 1;
        $_SESSION['roster_failures'] = $failures;
        if ($failures >= 5) {
            $_SESSION['roster_locked_until'] = $now + 30;
            $_SESSION['roster_failures'] = 0;
            $error = 'Too many attempts. Please try again in 30 seconds.';
        } else {
            $error = 'Incorrect password.';
        }
    }
}

$authenticated = !empty($_SESSION['roster_authenticated']);
if ($authenticated && empty($_SESSION['roster_csrf'])) {
    $_SESSION['roster_csrf'] = bin2hex(random_bytes(24));
}
?>
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex,nofollow,noarchive" />
  <title>Union Member Roster</title>
  <link rel="stylesheet" href="./roster.css?v=20260624_bulk_paste_names" />
</head>
<body class="<?= $authenticated ? 'roster-app-page' : 'roster-lock-page' ?>">
<?php if (!$authenticated): ?>
  <main class="lock-shell">
    <section class="lock-card" aria-labelledby="lockTitle">
      <div class="lock-mark" aria-hidden="true">A</div>
      <p class="eyebrow">PRIVATE UNION LEDGER</p>
      <h1 id="lockTitle">Union Member Roster</h1>
      <p class="lock-copy">Enter the password to access this page.</p>
      <form method="post" class="lock-form" autocomplete="off">
        <label for="password">Password</label>
        <input id="password" name="password" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="12" autofocus required />
        <?php if ($error !== ''): ?><p class="lock-error" role="alert"><?= htmlspecialchars($error, ENT_QUOTES, 'UTF-8') ?></p><?php endif; ?>
        <button type="submit">Enter</button>
      </form>
    </section>
  </main>
<?php else: ?>
  <header class="roster-header">
    <div>
      <p class="eyebrow">PRIVATE UNION LEDGER</p>
      <h1>Union Member Roster</h1>
      <p>Manage up to 40 member names and UIDs for each Union.</p>
    </div>
    <button id="logoutBtn" class="quiet-button" type="button">Lock</button>
  </header>

  <main class="roster-main">
    <section class="roster-toolbar" aria-label="Union management">
      <div class="roster-toolbar-actions">
        <button id="addAllianceBtn" class="add-alliance-button" type="button"><span aria-hidden="true">+</span> Add Union</button>
        <button id="saveAllBtn" class="save-all-button" type="button" disabled>Save All</button>
      </div>
    </section>

    <div id="pageStatus" class="page-status" role="status" aria-live="polite"></div>
    <section id="allianceList" class="alliance-list" aria-live="polite"></section>
    <section id="emptyState" class="empty-state" hidden>
      <strong>No Unions have been added.</strong>
      <span>Select + Add Union to get started.</span>
    </section>
  </main>

  <template id="allianceTemplate">
    <article class="alliance-card">
      <header class="alliance-card-head">
        <div class="alliance-title-field">
          <label>Union Name</label>
          <input class="alliance-name-input" type="text" maxlength="50" />
        </div>
        <div class="alliance-card-meta">
          <span class="member-count">0 / 40</span>
          <button class="paste-names-button" type="button">Paste Names</button>
          <button class="delete-alliance-button" type="button">Delete Union</button>
        </div>
      </header>
      <section class="bulk-paste-panel" hidden>
        <label>Paste one name per line</label>
        <textarea class="bulk-paste-input" rows="7" placeholder="Day6&#10;RampageDog&#10;Pessy"></textarea>
        <p>Names are added to empty slots. Existing names and UIDs are kept.</p>
        <div class="bulk-paste-actions">
          <button class="cancel-paste-button" type="button">Cancel</button>
          <button class="apply-paste-button" type="button">Add Names</button>
        </div>
      </section>
      <div class="roster-scroll" tabindex="0" aria-label="40 Union member entry fields">
        <div class="member-grid"></div>
      </div>
      <p class="alliance-status" role="status" aria-live="polite"></p>
    </article>
  </template>

  <script>window.ROSTER_CSRF = <?= json_encode($_SESSION['roster_csrf'], JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT) ?>;</script>
  <script src="./roster.js?v=20260624_bulk_paste_names" defer></script>
<?php endif; ?>
</body>
</html>
