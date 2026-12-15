# Vault Skills Manager (vsk) — AI Agent Skill 路由與管理工具

<p align="center">
  <a href="README.md"><b>English</b></a> • <a href="README_ZH.md"><b>繁體中文</b></a>
</p>

Vault Skills Manager (`vsk`) 會依照不同專案載入需要的 AI agent skills。它不把所有 skills 都放在全域環境，而是集中存放在本機 Vault，再把當前專案需要的 skills 連結到工作區。


這可以減少 system prompt 膨脹、降低無關規則干擾，並讓不同專案的 agent 環境更乾淨。

## vsk 可以做什麼

- 建立本機 skill Vault：`~/.vsk-vault/`。
- 將指定 skills 連結到專案：`.agent/skills/`（或 `.agents/skills/`）；可透過 profile 的 `targets` 選項額外連結到 Claude Code 使用的 `.claude/skills/`。
- 詢問並記錄使用者確認的專案類型與能力需求。
- 透過 `find-skills` 或 skills.sh 搜尋候選 skills，再與 Vault 中的精確來源比對。
- 匯入第三方 skills，保存來源頁面、下載網址、來源 ID 與版本資訊，並搭配安全掃描。
- 提供 Claude Code、Codex、Antigravity、Gemini 的 agent 設定指南。

## 致謝與定位

`vsk` 一開始是為了解決本地 Vault 管理與專案級 skill 路由問題而開發。然而，開發過程中，我們發現下面有一些既有工具很適合接進工作流程：

- [`vercel-labs/skills/find-skills`](https://github.com/vercel-labs/skills) 提供社群 skill 探索能力。`vsk` 會在找到 skill 之後，負責本地 Vault 管理、專案層級連結與 workspace profile。
- [NVIDIA SkillSpector](https://github.com/NVIDIA/skillspector) 提供 agent skills 的本地安全掃描能力。`vsk` 會整合 SkillSpector，在匯入第三方 skills 時提供可選的安裝前掃描。

這些都是獨立工具。`vsk` 會明確致謝，並在合適的地方整合它們；不取代它們，也不宣稱擁有它們負責的角色。

## 前置需求

- Node.js 16 或更新版本。
- npm，用來安裝 CLI。
- 可以寫入使用者家目錄與目前專案工作區。

除了 Node 內建模組之外，`vsk` 沒有額外的 npm runtime dependencies。

依功能才需要的相依性：

| 功能 | 額外需求 |
| :--- | :--- |
| 全域安裝 CLI | npm global install 權限，或可寫入的 user-level npm prefix。 |
| 匯入或更新 GitHub skills | Git 與網路連線。 |
| 透過 `skills.sh` 搜尋或匯入 skills | 網路連線；如果 API 要求驗證，需設定 `VERCEL_OIDC_TOKEN`。 |
| 安裝前安全掃描 | NVIDIA SkillSpector，或可讓 `vsk` 動態執行它的 `uv`/`uvx`。 |
| `vsk explain --ai` | `GEMINI_API_KEY`；可選擇設定 `GEMINI_MODEL`。僅在加上 `--ai` 時才會呼叫；技能內容會傳送至 Gemini API。 |

SkillSpector 建議在匯入第三方 skills 前安裝。基本 onboarding 不一定需要先安裝它。

## 快速開始

### 1. 安裝 CLI

```bash
npm install -g vault-skills-manager
vsk --help
```

如果是從本地 checkout 安裝開發版，請在 repository 根目錄執行：

```bash
npm install -g .
```

### 2. 建立 Vault

建議使用互動式 onboarding：

```bash
vsk onboard
```

寫入檔案前，精靈會讓你指定 Codex／Claude Code／Gemini／Antigravity／project-only、選用安全掃描器與第三方 `find-skills`，最後預覽並確認安裝計畫。

非互動式環境必須明確指定 Agent 並加入 `--yes`：

```bash
vsk onboard --agent codex --yes
```

可用 Agent：`codex`、`claude-code`、`gemini`、`antigravity`、`project-only`。

若要透過 `uv` 安裝 SkillSpector，並在可以執行安全掃描後匯入 `find-skills`：

```bash
vsk onboard --agent codex --skillspector install --install-find-skills --yes
```

### 3. 驗證環境

```bash
vsk doctor
```

`doctor` 是唯讀檢查，不會替你建立 Vault。若沒有選擇 `project-only`，可再執行 `vsk global-list` 查看選定 Agent 的全域連結。

### 4. 初始化專案

在每個專案工作區內確認專案類型與需要的能力：

```bash
vsk init --type "React 網頁應用程式" --capabilities "測試,無障礙"
vsk recommend
```

互動式終端也可以直接執行 `vsk init`，由 CLI 詢問這兩項資料。Agent 使用 vsk 時，應先在對話中詢問，再把使用者確認的答案傳給 `vsk init --type`。

`init` 只會建立空白 profile，不會根據掃描結果自行決定專案類型，也不會選取、下載或啟用任何 skill。

### 5. 審核候選並加入專案

推薦結果可能來自 `find-skills` 或 skills.sh。每個候選都必須先與 Vault catalog 比對：

- 已存在且來源相符：使用者核准後直接執行 `vsk add <skill>`。
- 不存在：顯示來源與下載網址，使用者核准後執行 `vsk import <source> --skill <name>`，通過安全掃描後再執行 `vsk add <skill>`。
- 同名但來源不同：停止，不重用也不覆寫。
- 只有 Vault 資料夾、但 catalog 沒有紀錄：視為未受管理項目，不直接掛載。

最後執行：

```bash
vsk sync
vsk status
```

## 日常使用流程

查看依目前已確認需求搜尋到的候選 skills：

```bash
vsk recommend
```

新增或移除專案 skills：

```bash
vsk add python-pro
vsk remove python-pro
```

同步 profile 與工作區連結：

```bash
vsk sync
```

查看目前狀態：

```bash
vsk status
```

## 常用指令

| 指令 | 用途 |
| :--- | :--- |
| `vsk onboard` | 建立 Vault 與首次使用環境。 |
| `vsk doctor` | 檢查 Node 版本、Vault 路徑與專案 profile 狀態。 |
| `vsk init [--type <描述>] [--capabilities <清單>]` | 記錄使用者確認的專案需求並建立空白 profile。 |
| `vsk recommend [--json]` | 依確認需求搜尋候選，並顯示精確 Vault 來源狀態。 |
| `vsk sync [--quiet]` | 將 profile 中的 Vault skills 連結到工作區。 |
| `vsk add <skill>` | 將 Vault catalog 中已受管理的 skill 加入 profile 並同步。 |
| `vsk remove <skill>` | 從專案 profile 移除 skill 並同步。 |
| `vsk list` | 列出 Vault 中可用的 skills。 |
| `vsk status` | 顯示目前專案啟用的 skills 與連結狀態。 |
| `vsk import <repo-url-or-skills.sh-id> --skill <name>` | 經使用者核准後匯入並保存可追溯來源。 |
| `vsk update <skill>` | 從來源更新已匯入的 skill。 |
| `vsk inventory --all` | 只讀盤點已知 skill 資料夾。 |
| `vsk conflicts --json` | 回報同名 skill 衝突供你檢查。 |
| `vsk global-list` | 列出全域連結的 skills。 |
| `vsk global-add <skill>` | 將 Vault skill 連結到全域環境。 |
| `vsk global-remove <skill>` | 移除全域 skill 連結。 |

語系旗標：

```bash
vsk --zh help
vsk --en help
```

## Agent 設定指南

- [Claude Code 設定](./docs/agents/claude-code.md)
- [Codex 設定](./docs/agents/codex.md)
- [Antigravity 設定](./docs/agents/antigravity.md)
- [Gemini 設定](./docs/agents/gemini.md)

## 安全掃描

匯入外部 skills 時，`vsk` 會在 `catalog.json` 保存來源類型、來源頁面、實際下載網址、來源 ID、匯入時間與版本雜湊，並可搭配 NVIDIA SkillSpector 在安裝前掃描風險。

若 Vault 已有同名 skill，`vsk import` 會比較 catalog 中的精確來源。來源相符時不重複下載；來源不同、檔案遺失或只有未登錄資料夾時會停止，避免誤掛載或覆寫。

不要把 Token、帳號或密碼嵌入來源網址。`vsk import` 會拒絕帶有 URL credentials 的 HTTP(S) 來源，避免認證資料被寫入 catalog。

若要在 onboarding 中選擇安裝安全掃描器與 `find-skills`：

```bash
vsk onboard --agent codex --skillspector install --install-find-skills --yes
```

手動安裝 SkillSpector：

```bash
uv tool install git+https://github.com/NVIDIA/skillspector.git
```

onboarding 不會自動下載 `find-skills`。只有在使用者明確選用且安全掃描可以執行時，才會匯入它。

如果掃描發現風險，`vsk import` 預設會停止安裝。只有在你已經審查並接受風險後，才使用 `--force`。

```bash
vsk import <repo-url> --skill <name> --force
```

## 運作方式

```mermaid
graph TD
    subgraph 全域環境
        V[~/.vsk-vault/]
        G[全域 agent skills]
    end
    subgraph 專案工作區
        C[.vsk/skill-profile.json]
        A[".agent/skills/ 與／或 .claude/skills/"]
    end
    R[find-skills 或 skills.sh] -->|候選與來源| V
    V -->|核准後 add / sync| A
    C -->|已確認需求與核准 skills| V
    G -->|router skill| C
```

Vault 只存一份 skills。每個專案用 `.vsk/skill-profile.json` 記錄已確認需求與核准的 skills。推薦只產生候選；`import` 將外部內容安全地收入 Vault，`add` 將已受管理的 skill 加入 profile，`sync` 才會依 profile 的 `targets` 建立連結（預設 `["agent"]` 即 `.agent/skills/` 或 `.agents/skills/`；加入 `"claude"` 則同時連結到 `.claude/skills/`，例如 `vsk init --type "<類型>" --targets agent,claude`）。

## 未來規劃

- Web 版視覺化 skill 管理介面。
- 對高風險匯入 skills 進行隔離環境評估。

## 授權

MIT License。詳見 [LICENSE](./LICENSE)。
