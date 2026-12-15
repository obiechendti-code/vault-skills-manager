export default {
  helpTitle: '保管庫技能管理器 (vsk) 說明',
  usage: '用法: vsk <指令> [選項]\n',
  coreCommandsTitle: '核心指令:',
  statusCommandsTitle: '狀態與診斷指令:',
  globalSettingsTitle: '全域設定:',
  setupTitle: '設定:',
  helpTip: '執行 "vsk help <指令>" 可查看該子指令的詳細選項。',
  unknownSubcommand: "未知的子指令: '{subcommand}'。改為顯示一般說明：\n",
  welcomeMsg: '\n\x1b[33m[vsk] 歡迎！看來您尚未初始化保管庫環境。\x1b[0m\n\x1b[36m若要開始使用，請執行: vsk onboard\x1b[0m\n',
  generalUsage: '用法: vsk <指令> [選項]\n指令列表: init, sync, add, remove, import, update, quarantine, restore, explain, list, info, find, search, check, status, inventory, conflicts, prune, doctor, validate, watch, recommend, global, global-add, global-remove, global-list, onboard, packs, version, help\n\n執行 "vsk help" 可查看詳細指令清單與使用指南。',
  tokenMissing: '\n\x1b[31m[錯誤] 存取 skills.sh API 需要驗證憑證。\x1b[0m\n\x1b[36m請在您的專案目錄下執行 "vercel env pull" 取得最新 Token，\n或設定 VERCEL_OIDC_TOKEN 環境變數。\x1b[0m\n',
  cloudAuditAlert: '\n\x1b[31m[安全警戒] 雲端安全審計攔截！\x1b[0m\n第三方安全機構判定技能 \'{skillName}\' 為有風險 (Verdict: {verdict}, Risk Level: {riskLevel})。\n{summary}\n若您確認此為誤報並想強制安裝，請在指令後方加上 --force。\n',
  onlineSearchHeader: '\n在 skills.sh 社群庫中找到下列符合關鍵字 \'{keyword}\' 的技能：\n',
  commands: {
    init: {
      summary: '確認專案需求並建立空白專案設定檔',
      syntax: 'vsk init [--type <描述>] [--capabilities <清單>] [--targets <agent,claude>]',
      desc: '詢問或記錄使用者確認的專案類型與能力需求，不會選取、下載或啟用任何 skill。--targets 指定連結目的地：agent（.agent/skills 或 .agents/skills，預設）及／或 claude（.claude/skills，供 Claude Code 讀取）。',
      example: 'vsk init --type "React 網頁應用程式" --capabilities "測試,無障礙"'
    },
    sync: {
      summary: '同步設定的技能至工作區，並剪除不活躍的連結',
      syntax: 'vsk sync [--quiet] [--dry-run]',
      desc: '建立符號連結（symlink）或目錄連結（junction）將 Vault 中的技能動態載入專案的各個目標資料夾：.agent/skills/（target agent，預設）及／或 .claude/skills/（target claude，透過 profile 的 targets 欄位或 vsk init --targets 設定）。--dry-run 只列出預計執行的動作（以 [dry-run] 開頭），不會變更任何檔案或狀態檔；結束代碼與實際執行相同。'
    },
    add: {
      summary: '新增單一技能至設定檔並執行同步',
      syntax: 'vsk add <skill>',
      desc: '新增特定技能至專案設定檔中，並立即觸發 sync。',
      example: 'vsk add python-pro'
    },
    remove: {
      summary: '從設定檔移除單一技能並執行同步',
      syntax: 'vsk remove <skill>',
      desc: '從專案設定檔中移除特定技能，並立即觸發 sync。',
      example: 'vsk remove python-pro'
    },
    import: {
      summary: '將遠端 skill 下載至 Vault',
      syntax: 'vsk import <repo-url-or-skills.sh-id> --skill <skill-name> [--force]',
      desc: '將使用者核准的 skill 下載至 Vault，並保存來源頁面、下載網址、來源 ID 與版本資訊。',
      note: '遇到未受管理資料夾或同名不同來源時會拒絕匯入。寫入 Vault 前會執行 SkillSpector 安全審查；若出現 CRITICAL/HIGH 警告將強制中斷並要求明確授權。'
    },
    update: {
      summary: '更新已導入技能的 GitHub 內容',
      syntax: 'vsk update <skill> [--force]',
      desc: '讀取已導入技能的原始 GitHub 來源並拉取最新版本更新。在安裝前會呼叫 SkillSpector 進行安全掃描；若出現 CRITICAL/HIGH 警告將強制中斷並要求明確授權。'
    },
    quarantine: {
      summary: '將指定技能移入可回復隔離區',
      syntax: 'vsk quarantine <path-or-skill> --reason <text>',
      desc: '將使用者明確選取的技能路徑移入 Vault quarantine，並寫入可還原 manifest。'
    },
    restore: {
      summary: '還原隔離區中的技能快照',
      syntax: 'vsk restore <snapshot-id>',
      desc: '將隔離快照還原至原始路徑，預設拒絕覆蓋既有檔案。'
    },
    info: {
      summary: '顯示特定技能的詳細來源與狀態',
      syntax: 'vsk info <skill>',
      desc: '顯示保管庫中特定技能的導入來源、導入時間、物理路徑與同步狀態。'
    },
    find: {
      summary: '在保管庫中搜尋包含關鍵字的技能',
      syntax: 'vsk find <keyword>',
      desc: '搜尋所有名稱或說明（SKILL.md）中包含特定關鍵字的技能。'
    },
    search: {
      summary: '搜尋 skills.sh 並與 Vault 比對',
      syntax: 'vsk search <keyword>',
      desc: '搜尋 skills.sh，並依精確來源回報已安裝、可匯入、來源衝突或未受管理狀態。'
    },
    check: {
      summary: '檢測保管庫技能的遠端更新並進行安全升級',
      syntax: 'vsk check <skill>',
      desc: '查詢特定技能的遠端 Commit 狀態，並在發現更新且通過安全掃描時，提示使用者是否進行更新。'
    },
    explain: {
      summary: '分析、解釋並審查遠端或本地的技能',
      syntax: 'vsk explain <url-or-path> [--ai]',
      desc: '解析、說明並稽核遠端 (GitHub 倉庫 / Raw Markdown 網址) 或本地端的技能。',
      note: '會自動剖析程式結構與進行安全風險評估。僅在帶有 --ai 參數時（需設定 GEMINI_API_KEY）才會呼叫 Gemini API 產生語意分析報告，技能內容會傳送至 Gemini。'
    },
    list: {
      summary: '列出保管庫中所有可用的技能',
      syntax: 'vsk list',
      desc: '列出所有已下載或建立並儲存在全域保管庫（Vault）中的技能。'
    },
    status: {
      summary: '顯示活躍的工作區技能與同步狀態',
      syntax: 'vsk status',
      desc: '顯示目前專案所連結的活動技能、路徑，以及最後一次同步時間。'
    },
    inventory: {
      summary: '只讀分析技能資料夾，不修改檔案',
      syntax: 'vsk inventory [--all] [--json]',
      desc: '盤點工作區與已知 Agent 技能資料夾中的候選技能，並標示需要使用者決策的風險。'
    },
    conflicts: {
      summary: '只讀回報同名技能衝突',
      syntax: 'vsk conflicts [--json]',
      desc: '分析同名技能的內容雜湊與風險提示，不自動選擇或修改檔案。'
    },
    prune: {
      summary: '剪除工作區中所有技能符號連結',
      syntax: 'vsk prune',
      desc: '清理並移除專案工作區中所有的技能軟連結/捷徑。'
    },
    doctor: {
      summary: '檢查 Node 版本、保管庫路徑與健康狀態',
      syntax: 'vsk doctor',
      desc: '診斷本地環境，確認 Node.js 版本、Vault 目錄結構健康與設定檔是否有效。'
    },
    validate: {
      summary: '驗證所有保管庫中的技能是否均包含 SKILL.md',
      syntax: 'vsk validate',
      desc: '檢查保管庫（Vault）中所有的技能，確保其格式符合規範（必須含有 SKILL.md）。'
    },
    watch: {
      summary: '監控工作區設定檔，並在變更時自動同步',
      syntax: 'vsk watch',
      desc: '在背景監控專案設定檔與保管庫狀態，一旦偵測到變更便自動執行 sync。'
    },
    recommend: {
      summary: '依使用者確認的專案需求搜尋 skills',
      syntax: 'vsk recommend [--type <描述>] [--capabilities <清單>] [--json]',
      desc: '依使用者確認的專案需求搜尋 skills.sh，以 Vault 來源資料比對候選，離線時退回已受管理的本機 skills。'
    },
    global: {
      summary: '開啟互動式選單以管理全域活躍技能',
      syntax: 'vsk global',
      desc: '啟動互動式 CLI 選單，讓您方便地將技能連結至全域環境。'
    },
    'global-add': {
      summary: '連結技能至全域環境',
      syntax: 'vsk global-add <skill>',
      desc: '將特定的 Vault 技能連結至全域環境，使其在所有專案皆可使用。'
    },
    'global-remove': {
      summary: '從全域環境移除已連結的技能',
      syntax: 'vsk global-remove <skill>',
      desc: '移除已連結到全域環境的技能捷徑。'
    },
    'global-list': {
      summary: '列出所有全域連結的技能',
      syntax: 'vsk global-list',
      desc: '列出目前全域環境中所有活動的技能連結。'
    },
    onboard: {
      summary: '執行環境初始化引導精靈',
      syntax: 'vsk onboard [--agent <agent>] [--install-find-skills] [--skillspector install] [--yes]',
      desc: '先預覽安裝計畫，再建立 Vault，並為明確選定的 Agent 建立 router 連結。第三方 find-skills 必須由使用者選用。',
      example: 'vsk onboard',
      note: '自動化時使用 --agent <agent> --yes；可選 agent：codex、claude-code、gemini、antigravity、project-only。'
    },
    packs: {
      summary: '列出或說明 starter pack 建議',
      syntax: 'vsk packs list [--json] | vsk packs explain <pack-name>',
      desc: '顯示精選 starter pack 建議，但不會自動安裝可選技能。'
    },
    help: {
      summary: '顯示說明指南',
      syntax: 'vsk help [command]',
      desc: '顯示通用說明或特定子指令的詳細操作指南。'
    }
  }
};
