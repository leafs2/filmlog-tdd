# 「電影推薦」功能：軟體測試紀錄

分支：`feature/movie-recommendations`

以 TDD 開發：每一層（lib → services → hook 與畫面 → E2E）都先寫會失敗的測試（紅燈），再寫實作（綠燈），然後重構。本文件第 1～4 節是寫測試前的分析，也是測試要驗證的規格；第 5 節之後在開發過程中補上。

## 1. 需求

在待看清單下方新增「Recommended for you」區塊，依使用者已看且評分高的電影，透過 [TMDB API](https://developer.themoviedb.org/) 推薦還沒看過的電影。

### 1.1 使用者看到的流程

1. 按「Get recommendations」才開始查詢；開啟網站時不會自動查詢，以節省 API 額度。
2. 區塊顯示最多 10 部推薦電影，每部有海報、片名、年份、TMDB 評分。
3. 按「Plan it」把電影加入待看清單（沿用現有的 `addToWatch`），該片從推薦區塊消失。
4. 推薦結果不儲存；重新整理頁面後要再按一次。

### 1.2 推薦的計算方式

| 步驟 | 規則 |
|---|---|
| ① 挑種子片 | 從已看清單挑**個人評分 ≥ 7** 的電影，依評分由高到低取**最多 3 部**。評分相同時，觀看日期較近的優先（`Can't remember` 與空白視為最舊），再相同時 `id` 較小的優先 |
| ② 查詢推薦 | 每部種子片：`/find/{imdb_id}` 取得 TMDB ID，再查 `/movie/{tmdb_id}/recommendations`（第 1 頁） |
| ③ 合併排序 | 依 TMDB ID 合併。排序：被越多部種子推薦越前面 → TMDB 評分（`vote_average`）高者優先 → 片名字母順序 |
| ④ 排除 | 種子片本身直接排除（比對 TMDB ID，不需額外請求）。其餘候選片依排名順序查 `/movie/{tmdb_id}/external_ids` 取得 IMDb ID，排除**已看過**與**已在待看清單**的電影，也排除沒有 IMDb ID 的電影 |
| ⑤ 限制數量 | 湊滿 **10 部**就停止；查 IMDb ID 的請求**最多 20 次**，用完就以目前的結果為準 |

IMDb ID 比對前一律轉成小寫，與待看清單的規則相同。

### 1.3 設計決定

- **TMDB 的推薦結果沒有 IMDb ID**，但本專案的已看清單、待看清單、「不重複」規則都以 IMDb ID 為準，所以第 ④ 步要逐一查 `external_ids`。為了不讓一次推薦用掉太多額度，設定 20 次的上限。一次推薦最多約 26 個請求（3 + 3 + 20）。
- **以按鈕觸發，不自動查詢**：每次開網站都查會很快用完額度，而且推薦不是每次都需要。
- **推薦結果不存入 `localStorage`**：TMDB 的推薦會變動，而且存檔只放使用者自己填的資料（與 OMDb 資料的處理方式一致）。

### 1.4 API

| 用途 | 請求 | 使用的欄位 |
|---|---|---|
| IMDb ID → TMDB ID | `GET /3/find/{imdb_id}?api_key=…&external_source=imdb_id` | `movie_results[0].id` |
| 推薦清單 | `GET /3/movie/{tmdb_id}/recommendations?api_key=…&page=1` | `results[].id`、`title`、`release_date`、`poster_path`、`vote_average` |
| TMDB ID → IMDb ID | `GET /3/movie/{tmdb_id}/external_ids?api_key=…` | `imdb_id`（可能為 `null`） |

- Base URL：`https://api.themoviedb.org/3`；海報：`https://image.tmdb.org/t/p/w342{poster_path}`。
- API key 從 `VITE_TMDB_API_KEY` 讀取，在 build 時打包進前端（與 OMDb key 相同的限制，請使用這個專案專用的 key）。
- TMDB 的授權只限非商業用途，並要求標示資料來源，所以頁尾要加上 TMDB 的出處說明。

### 1.5 畫面狀態

| 狀態 | 畫面 |
|---|---|
| 尚未查詢 | 「Get recommendations」按鈕 |
| 查詢中 | 按鈕停用，顯示載入中 |
| 有結果 | 最多 10 張推薦卡片，每張有「Plan it」 |
| 沒有結果 | 「No new recommendations right now.」 |
| 沒有種子片 | 提示先幫幾部電影評 7 分以上 |
| 沒有設定 key | 提示需要設定 TMDB API key，不顯示按鈕 |
| 錯誤 | 依原因顯示不同訊息，並可重試（見 2.3） |

畫面文字（整合測試依這些文字驗證）：

| 情況 | 文字 |
|---|---|
| 區塊標題（`region` 名稱） | Recommended for you |
| 查詢按鈕 | Get recommendations |
| 卡片按鈕 | 文字「Plan it」，無障礙名稱「Plan {片名}」 |
| 沒有 key | 包含「TMDB API key」，說明如何設定 `VITE_TMDB_API_KEY` |
| 沒有種子 | 包含「Rate a few films 7 or higher」 |
| 沒有結果 | No new recommendations right now. |
| key 無效 | 包含「API key」 |
| 請求太多 | 包含「Too many requests」 |
| 網路錯誤 | 包含「Couldn't reach TMDB」 |
| 「Plan it」存檔失敗 | 包含「Couldn't save」（與待看清單相同） |
| 頁尾出處 | This product uses the TMDB API but is not endorsed or certified by TMDB.，以及連到 `https://www.themoviedb.org/` 的連結「The Movie Database (TMDB)」 |

錯誤訊息使用 `role="alert"`。查詢中不使用 `role="status"`，因為頁面的載入畫面已經使用這個角色。

## 2. 等價劃分（EP）

### 2.1 挑種子片：`pickSeeds(movies)`

| 編號 | 類別 | 代表值 | 預期結果 |
|---|---|---|---|
| EP-SEED-1 | 有效：評分在門檻以上 | 評分 8.5 | 是種子 |
| EP-SEED-2 | 無效：評分低於門檻 | 評分 5 | 不是種子 |
| EP-SEED-3 | 無效：未評分 | 評分 0 | 不是種子 |
| EP-SEED-4 | 已看清單是空的 | `[]` | 沒有種子 |
| EP-SEED-5 | 排序：評分不同 | 7.5、9.0、8.0 | 依序為 9.0、8.0、7.5 |
| EP-SEED-6 | 排序：評分相同，觀看日期不同 | 同為 8 分，2025-01-01 與 2025-03-01 | 2025-03-01 優先 |
| EP-SEED-7 | 排序：評分相同，其中一部日期為 `Can't remember` | 同為 8 分 | 有日期的優先 |
| EP-SEED-8 | 排序：評分與日期都相同 | `id` 2 與 1 | `id` 1 優先 |

### 2.2 合併排序與排除：`rankCandidates(lists, seedTmdbIds)`、`selectUnknown(...)`

| 編號 | 類別 | 代表值 | 預期結果 |
|---|---|---|---|
| EP-RANK-1 | 被多部種子推薦 | A 出現在 3 份清單、B 出現在 1 份 | A 排在 B 前面 |
| EP-RANK-2 | 推薦次數相同，評分不同 | 同為 1 次，評分 7.2 與 8.1 | 8.1 優先 |
| EP-RANK-3 | 推薦次數與評分都相同 | 片名 `Memento` 與 `Alien` | `Alien` 優先 |
| EP-RANK-4 | 同一部片出現在多份清單 | 同一個 TMDB ID 出現 2 次 | 只出現 1 次，推薦次數為 2 |
| EP-RANK-5 | 候選片是種子片本身 | 候選片的 TMDB ID 等於某部種子 | 排除，不查 IMDb ID |
| EP-RANK-6 | 所有清單都是空的 | `[[], [], []]` | 沒有候選片 |
| EP-EXCL-1 | 候選片已看過 | IMDb ID 在已看清單 | 排除 |
| EP-EXCL-2 | 候選片已在待看清單 | IMDb ID 在待看清單 | 排除 |
| EP-EXCL-3 | 大小寫不同但同一部片 | `TT0468569` 與已看的 `tt0468569` | 排除 |
| EP-EXCL-4 | 候選片沒有 IMDb ID | `imdb_id: null` | 排除 |
| EP-EXCL-5 | 候選片是新的 | 不在任何清單 | 保留 |
| EP-EXCL-6 | 已知清單中的 ID 是大寫 | 待看清單存了 `TT0816692`，候選片為 `tt0816692` | 排除（由變異體 R6b 發現，見 5.1） |

### 2.3 TMDB 回應：`services/tmdb.ts`

依「使用者要採取的行動」劃分（見 [add-movie.md 3.3.7](add-movie.md) 的教訓：不要把「網路中斷」與「key 無效」歸為同一類）。

| 編號 | 類別 | 回應 | 回傳 | 使用者該做什麼 |
|---|---|---|---|---|
| EP-TMDB-1 | 成功 | 200，有資料 | `ok` | — |
| EP-TMDB-2 | 查無此片 | `/find` 的 `movie_results` 為空，或 404 | `not_found` | 不需處理，跳過這部種子 |
| EP-TMDB-3 | key 無效 | 401 | `invalid_key` | 檢查 key |
| EP-TMDB-4 | 請求太多 | 429 | `rate_limited` | 稍後再試 |
| EP-TMDB-5 | 網路錯誤 | `fetch` 丟出錯誤 | `network` | 檢查網路 |
| EP-TMDB-6 | 伺服器錯誤或格式不對 | 500，或 JSON 缺少欄位 | `network` | 稍後再試 |
| EP-TMDB-7 | 沒有設定 key | `apiKey` 為空字串 | `no_key`，不發請求 | 設定 key |

EP-TMDB-1～7 對三個函式（`findTmdbId`、`fetchRecommendations`、`fetchImdbId`）各測一次。另外兩類只出現在特定回應：`/find` 的 `movie_results` 為空（EP-TMDB-2），以及 `/find` 缺少 `movie_results`、推薦清單缺少 `results`（EP-TMDB-6）。

請求與欄位對應（不屬於 EP 劃分，但規定了和 TMDB 的介面）：

| 編號 | 驗證重點 |
|---|---|
| TMDB-REQ-1～3 | 三個請求的完整網址，與 1.4 節相同 |
| TMDB-REQ-4 | 沒有傳入 `apiKey` 時，使用 `VITE_TMDB_API_KEY` |
| TMDB-REQ-5 | 沒有傳入 `apiKey`，也沒有設定 `VITE_TMDB_API_KEY` → `no_key`，不發請求（由覆蓋率發現，見 5.2） |
| TMDB-MAP-1 | `/find` 取 `movie_results` 的第一筆 |
| TMDB-MAP-2 | 推薦項目轉成 `TmdbFilm`：`id` → `tmdb_id`、`release_date` 的年份 → `year`、`poster_path` → 完整海報網址、`vote_average` → `tmdb_rating` |
| TMDB-MAP-3 | 沒有上映日期（空字串或缺少欄位）→ `year` 為 `''` |
| TMDB-MAP-4 | 沒有海報 → `poster` 為 `null` |
| TMDB-MAP-5 | 推薦清單是空的 → 成功，回傳空陣列 |
| TMDB-MAP-6 | `external_ids` 取 `imdb_id` |
| TMDB-MAP-7 | `imdb_id` 為 `null`、空字串或缺少 → `null` |

### 2.4 整個流程：`getRecommendations(...)`

| 編號 | 類別 | 情境 | 預期結果 |
|---|---|---|---|
| EP-REC-1 | 正常 | 3 部種子都查得到 | `ok`，依 1.2 的規則排序 |
| EP-REC-2 | 沒有種子 | 沒有評分 ≥ 7 的片 | `no_seeds`，**不發任何請求** |
| EP-REC-3 | 部分種子查不到 | 3 部中 1 部 `not_found` | 用其他 2 部的結果 |
| EP-REC-4 | 部分種子網路錯誤 | 3 部中 1 部 `network` | 用其他 2 部的結果 |
| EP-REC-5 | 所有種子都失敗 | 3 部都是 `network` | `network` |
| EP-REC-6 | 所有種子都查不到 | 3 部都是 `not_found` | `ok`，結果為空 |
| EP-REC-7 | key 無效 | 查種子、查推薦、查 IMDb ID 任何一步 401 | `invalid_key`，**立刻停止**，不再發請求 |
| EP-REC-8 | 請求太多 | 任何一步 429 | `rate_limited`，立刻停止 |
| EP-REC-9 | 查 IMDb ID 時網路錯誤 | 某部候選片的 `external_ids` 失敗 | 跳過該片，計入 20 次上限 |
| EP-REC-10 | 沒有設定 key | `apiKey` 為空 | `no_key`，不發請求 |
| EP-REC-11 | 候選片已看過（不是種子）或已在待看清單 | 已看清單與待看清單都要納入比對 | 排除 |
| EP-REC-12 | 查 IMDb ID 時 TMDB 回應查無此片 | `external_ids` 為 `not_found` | 跳過該片 |

為了能「立刻停止」，各步驟依序發出請求，不同時發出：種子依評分順序逐一查詢，候選片依排名順序逐一查 IMDb ID。

### 2.5 畫面與 hook

| 編號 | 類別 | 情境 | 預期結果 |
|---|---|---|---|
| EP-UI-1 | 按下按鈕 | 有結果 | 顯示推薦卡片 |
| EP-UI-2 | 按「Plan it」成功 | — | 加入待看清單，從推薦中消失，頁首 To Watch 數量 +1 |
| EP-UI-3 | 按「Plan it」失敗 | 存檔失敗 | 顯示錯誤，卡片保留 |
| EP-UI-4 | 推薦顯示中，從別處加入同一部片 | 用「Add film」記錄或從搜尋加入待看 | 卡片消失 |
| EP-UI-5 | 每種錯誤 | `invalid_key`、`rate_limited`、`network` | 各自顯示不同訊息，可重試 |
| EP-UI-6 | 沒有種子、沒有結果、沒有 key | — | 顯示 1.5 對應的提示 |
| EP-UI-7 | 連點按鈕 | 查詢中再按一次 | 只查詢一次 |
| EP-UI-8 | 出處 | — | 頁尾有 TMDB 的出處說明與連結 |

測試對應：

| 編號 | 測試檔 | 驗證重點 |
|---|---|---|
| UREC-1 | `useRecommendations.test.ts` | 沒有 key → `no_key`，按了也不查詢 |
| UREC-2 | 同上 | 有 key → `idle`，不會自動查詢 |
| UREC-3 | 同上 | 查詢中 → `loading`，完成 → `ready` |
| UREC-4 | 同上 | EP-UI-4：推薦中的片被加入待看或已看清單（大小寫不同也算）→ 消失 |
| UREC-5 | 同上 | EP-UI-7：查詢中再按 → 只查詢一次 |
| UREC-6、7 | 同上 | 每種失敗原因對應到畫面狀態；流程回報 `no_key` → `no_key` |
| UREC-8 | 同上 | 失敗後可以重試 |
| UREC-9 | 同上 | 查詢使用按下當時的清單 |
| UREC-10 | 同上 | 沒有新片 → `ready`，清單為空 |
| RECI-1 | `Recommend.integration.test.tsx` | 開啟頁面時不發出任何 TMDB 請求（1.1） |
| RECI-2 | 同上 | EP-UI-1 |
| RECI-3 | 同上 | EP-UI-2 |
| RECI-4 | 同上 | EP-UI-3 |
| RECI-5 | 同上 | EP-UI-4（從「Plan a film」加入同一部片） |
| RECI-6 | 同上 | EP-UI-5：401、429、網路錯誤各自的訊息，並可重試 |
| RECI-7 | 同上 | EP-UI-6：沒有種子、沒有結果、沒有 key |
| RECI-8 | 同上 | EP-UI-7：快速點兩下只查一輪 |
| RECI-9 | 同上 | EP-UI-8：頁尾出處 |
| RECI-10 | 同上 | EP-UI-7（「Plan it」）：儲存中再點一次只加入一次、不顯示錯誤（綠燈時依覆蓋率補上，見 5.4 節） |

## 3. 邊界值分析（BVA）

### 3.1 評分門檻（≥ 7）

評分最多一位小數，所以門檻兩側是 6.9 與 7.0。

| 編號 | 評分 | 預期結果 |
|---|---|---|
| BVA-SEED-1 | 6.9（門檻 − 0.1） | 不是種子 |
| BVA-SEED-2 | 7.0（門檻） | 是種子 |
| BVA-SEED-3 | 7.1（門檻 + 0.1） | 是種子 |
| BVA-SEED-4 | 10（評分上限） | 是種子 |

### 3.2 種子數量（最多 3 部）

| 編號 | 符合條件的片數 | 預期種子數 |
|---|---|---|
| BVA-SEEDN-1 | 0 | 0（`no_seeds`） |
| BVA-SEEDN-2 | 1 | 1 |
| BVA-SEEDN-3 | 2（上限 − 1） | 2 |
| BVA-SEEDN-4 | 3（上限） | 3 |
| BVA-SEEDN-5 | 4（上限 + 1） | 3，評分最低的不選 |

### 3.3 顯示數量（最多 10 部）

| 編號 | 排除後的候選片數 | 預期顯示數 |
|---|---|---|
| BVA-LIMIT-1 | 0 | 0（沒有結果） |
| BVA-LIMIT-2 | 9（上限 − 1） | 9 |
| BVA-LIMIT-3 | 10（上限） | 10 |
| BVA-LIMIT-4 | 11（上限 + 1） | 10，且第 11 部**不查** IMDb ID |

### 3.4 查 IMDb ID 的次數（最多 20 次）

| 編號 | 情境 | 預期結果 |
|---|---|---|
| BVA-LOOKUP-1 | 前 19 部都已看過，第 20 部是新的 | 查 20 次，顯示 1 部 |
| BVA-LOOKUP-2 | 前 20 部都已看過，第 21 部是新的 | 查 20 次就停止，第 21 部不查，結果為空 |
| BVA-LOOKUP-3 | 種子片本身排在候選片中 | 直接排除，不計入 20 次 |

## 4. 測試規劃

| 層級 | 測試檔 | 編號 | 方法 |
|---|---|---|---|
| 純函式 | `src/lib/recommend.test.ts` | EP-SEED、EP-RANK、EP-EXCL、BVA-SEED、BVA-SEEDN、BVA-LIMIT | 表格式測試（`it.each`） |
| TMDB 用戶端 | `src/services/tmdb.test.ts` | EP-TMDB、TMDB-REQ、TMDB-MAP | 注入 `fetchFn`（Stub、Spy）；`vi.stubEnv` 模擬環境變數 |
| 推薦流程 | `src/services/recommend.test.ts` | EP-REC、BVA-LOOKUP、BVA-LIMIT-4、REC-REAL-1 | 注入假的 TMDB 用戶端（Fake），記錄每個請求；REC-REAL-1 改用真的用戶端加 `fetch` Stub |
| Hook | `src/hooks/useRecommendations.test.ts` | UREC（含 EP-UI-4、EP-UI-7） | 注入推薦流程與「是否有 key」 |
| 畫面整合 | `src/components/Recommend.integration.test.tsx` | EP-UI | Testing Library ＋ MSW 模擬 TMDB（`src/test/tmdbServer.ts`） |
| E2E | `e2e/recommend.e2e.ts` | E2E-13～16 | Puppeteer，在瀏覽器內攔截 TMDB 請求，使用假 key |

所有測試都不需要網路，也不會用到真的 TMDB key。

### 4.1 預計的變異測試

| 變異體 | 植入的錯誤 | 預期抓到它的測試 |
|---|---|---|
| R1 | 評分門檻 `>= 7` 改成 `> 7` | BVA-SEED-2 |
| R2 | 種子上限 3 改成 4 | BVA-SEEDN-5 |
| R3 | 顯示上限 10 改成 11 | BVA-LIMIT-4 |
| R4 | 查 IMDb ID 的上限 20 改成 21 | BVA-LOOKUP-2 |
| R5 | 排序時不比推薦次數 | EP-RANK-1 |
| R6 | 比對 IMDb ID 時不轉小寫 | EP-EXCL-3 |
| R7 | 401 歸類為 `network` | EP-TMDB-3、EP-REC-7 |
| R8 | 沒有種子時仍然發請求 | EP-REC-2 |
| R9 | 「Plan it」成功後不移除卡片 | EP-UI-2 |

## 5. TDD 執行過程

| 階段 | 內容 | 紅燈 commit | 綠燈 commit | CI 結果 |
|---|---|---|---|---|
| 0 | 分析（本文件第 1～4 節） | — | — | — |
| 1 | `lib/recommend.ts` | `a59f5b3` | `a21b1bd` | 紅燈：[失敗](https://github.com/leafs2/filmlog-tdd/actions/runs/47486459439)（Lint、型別檢查通過，在「Unit + integration tests」失敗；E2E 通過）；綠燈：[通過](https://github.com/leafs2/filmlog-tdd/actions/runs/47487049857)（兩個 job 皆通過） |
| 2 | `services/tmdb.ts` | `f59770c` | `1dda1e1` | 紅燈：[失敗](https://github.com/leafs2/filmlog-tdd/actions/runs/47487508589)（Lint、型別檢查通過，在「Unit + integration tests」失敗；E2E 通過）；綠燈：[通過](https://github.com/leafs2/filmlog-tdd/actions/runs/47487981313)（兩個 job 皆通過） |
| 3 | `services/recommend.ts` | `6366e08` | `92f1a7f` | 紅燈：[失敗](https://github.com/leafs2/filmlog-tdd/actions/runs/47490577565)（Lint、型別檢查通過，在「Unit + integration tests」失敗；E2E 通過）；綠燈：[通過](https://github.com/leafs2/filmlog-tdd/actions/runs/47491100976)（兩個 job 皆通過） |
| 4 | hook 與畫面 | `bef7c0e` | `ed78cde` | 紅燈：[失敗](https://github.com/leafs2/filmlog-tdd/actions/runs/47491596029)（Lint、型別檢查通過，在「Unit + integration tests」失敗；E2E 通過）；綠燈：[通過](https://github.com/leafs2/filmlog-tdd/actions/runs/47494099488)（兩個 job 皆通過） |
| 5 | E2E | `8d84c85` | `fdf3d14` | 紅燈：[失敗](https://github.com/leafs2/filmlog-tdd/actions/runs/47495563342)（Lint、型別檢查、單元與整合測試、建置都通過，只有「E2E tests」失敗）；綠燈：[通過](https://github.com/leafs2/filmlog-tdd/actions/runs/47497205404)（兩個 job 皆通過） |
| 6 | 文件與 README（只改文件，不分紅綠燈） | — | （待 commit） | — |

### 5.1 階段 1：`lib/recommend.ts`

測試位於 `src/lib/recommend.test.ts`，編號與第 2、3 節相同。

| 階段 | 動作 | 結果（本機） |
|---|---|---|
| Red | 新增型別 `src/types/recommend.ts`，以及只會丟出 `not implemented` 的空殼 `pickSeeds`、`rankCandidates`、`selectUnknown`，讓每個測試都實際跑到；寫 37 個測試 | **37 個全部失敗**，失敗原因都是 `not implemented`；原有 433 個仍全部通過。Lint 與型別檢查通過 |
| Green | 實作三個函式；門檻集中在 `RECOMMEND_LIMITS` | **第一次執行 37 個全部通過**；全部 470 個通過 |
| Refactor | 移除實作時多寫的「同一份清單重複出現只算一次」：沒有測試要求這個行為，TMDB 也不會在同一頁重複回傳同一部片 | 仍全部通過 |
| 變異測試 | 16 個變異體，見 5.1.2 | 15 個被殺死、1 個存活（R6b） |
| 補測 | 依 R6b 新增 EP-EXCL-6 | 38 個全部通過；全部 471 個通過。Lint 與型別檢查通過 |

紅燈的 37 個測試組成：EP-SEED 9 個、BVA-SEED 4 個、BVA-SEEDN 6 個、EP-RANK 7 個、EP-EXCL 6 個、保留排名順序 1 個、BVA-LIMIT 4 個。EP-SEED-7、EP-RANK-6、EP-EXCL-5、BVA-SEEDN-5 各有兩個案例（例如 EP-SEED-7 分別測 `Can't remember` 與空白日期）。

BVA-LIMIT-4 在這一層只驗證「最多顯示 10 部」；「第 11 部不查 IMDb ID」屬於流程，在階段 3 的 `src/services/recommend.test.ts` 驗證。

#### 5.1.1 覆蓋率

| 指標 | `src/lib/recommend.ts` | 整個專案 | 下限 |
|---|---|---|---|
| Statements | 100% | 97.94% | 95% |
| Branches | 100% | 94.49% | 90% |
| Functions | 100% | 98.85% | 95% |
| Lines | 100% | 99.02% | 95% |

#### 5.1.2 變異測試

每次只植入一個錯誤，執行 `src/lib/recommend.test.ts`，跑完立即還原。

| 變異體 | 植入的錯誤 | 結果 | 抓到它的測試 |
|---|---|---|---|
| R1 | 評分門檻 `>=` 改成 `>` | 被殺死 | BVA-SEED-2 |
| R2 | 種子上限 3 改成 4 | 被殺死 | BVA-SEEDN-5 |
| R3 | 顯示上限 10 改成 11 | 被殺死 | BVA-LIMIT-4 |
| R5 | 排序時不比推薦次數 | 被殺死 | EP-RANK-1 |
| R6 | 候選片的 IMDb ID 不轉小寫 | 被殺死 | EP-EXCL-3、EP-EXCL-5 |
| R6b | 已知清單的 IMDb ID 不轉小寫 | **存活** → 補 EP-EXCL-6 後被殺死 | EP-EXCL-6 |
| RA | 種子排序不比觀看日期 | 被殺死 | EP-SEED-6、EP-SEED-7 |
| RB | 種子同分時 `id` 大的優先 | 被殺死 | EP-SEED-8 |
| RC | 排序時不比 TMDB 評分 | 被殺死 | EP-RANK-2 |
| RD | 片名排序反過來 | 被殺死 | EP-RANK-3 |
| RE | 不排除種子片本身 | 被殺死 | EP-RANK-5 |
| RF | 重複推薦不累加次數 | 被殺死 | EP-RANK-1、EP-RANK-4 |
| RG | 保留沒有 IMDb ID 的片 | 被殺死 | EP-EXCL-4 |
| RH | 保留已看過、已在待看的片 | 被殺死 | EP-EXCL-1～3、保留排名順序 |
| RI | 回傳原本大小寫的 IMDb ID | 被殺死 | EP-EXCL-5 |
| RJ | 數量上限的判斷 `===` 改成 `>` | 被殺死 | BVA-LIMIT-4 |

**變異分數：補測前 15 / 16，補測後 16 / 16。**

> **R6b 為什麼是真的漏洞**：原本的測試裡，已知清單的 ID 都是小寫，所以拿掉「已知 ID 轉小寫」也不會失敗。但在 IMDb ID 驗證加入之前（commit `298b9de`），待看清單會照使用者輸入的原樣儲存 ID，例如 `TT0816692`。這些舊資料仍可能留在使用者的瀏覽器裡，所以這個轉換是必要的，必須有測試鎖住。

預計的變異體 R4、R7～R9 屬於階段 2～4 的程式，在對應的階段執行。

### 5.2 階段 2：`services/tmdb.ts`

測試位於 `src/services/tmdb.test.ts`，編號見 2.3 節。

| 階段 | 動作 | 結果（本機） |
|---|---|---|
| Red | 建立空殼 `findTmdbId`、`fetchRecommendations`、`fetchImdbId`（只會丟出 `not implemented`），以及結果型別 `TmdbResult`、`TmdbFailure`；寫 41 個測試 | **41 個全部失敗**，失敗原因都是 `not implemented`；原有 471 個仍全部通過。Lint 與型別檢查通過 |
| Green | 實作三個函式與共用的 `get()`：沒有 key 就不發請求；HTTP 狀態依 `STATUS_FAILURES` 對應到 401 → `invalid_key`、404 → `not_found`、429 → `rate_limited`，其他非 2xx → `network`；`fetch` 或 JSON 解析丟出錯誤 → `network` | **第一次執行 41 個全部通過**；全部 512 個通過 |
| 補測 | 覆蓋率顯示 `tmdb.ts` 的 Branches 只有 96.77%：「沒有設定 `VITE_TMDB_API_KEY`」的分支從未執行。新增 TMDB-REQ-5 | 42 個全部通過；全部 513 個通過；`tmdb.ts` 四項覆蓋率 100% |
| Refactor | 三個函式共用 `get()`，HTTP 狀態集中在 `STATUS_FAILURES` 表格；實作時已完成，沒有另做重構 | — |
| 變異測試 | 19 個變異體，見 5.2.2 | **19 / 19 被殺死** |

41 個測試的組成：TMDB-REQ 4 個、TMDB-MAP 10 個、EP-TMDB-1～7 對三個函式各 8 個（EP-TMDB-6 有 500 與非 JSON 兩個案例）共 24 個、只出現在特定回應的 EP-TMDB 3 個。

測試替身：

| 替身 | 種類 | 用途 |
|---|---|---|
| `mockFetch(status, body)` | Stub ＋ Spy | 回傳指定的 HTTP 狀態與 JSON，並記錄請求網址（TMDB-REQ）與是否發出請求（EP-TMDB-7） |
| `offlineFetch()` | Stub | 模擬網路中斷，`fetch` 丟出 `TypeError` |
| `notJsonFetch()` | Stub | 200 但內容不是 JSON |
| `vi.stubEnv` | Fake | 模擬 `VITE_TMDB_API_KEY`，不需要真的 key |

#### 5.2.1 覆蓋率

| 指標 | `src/services/tmdb.ts`（補測前 → 後） | 整個專案 | 下限 |
|---|---|---|---|
| Statements | 100% | 98.02% | 95% |
| Branches | 96.77% → **100%** | 94.72% | 90% |
| Functions | 100% | 98.87% | 95% |
| Lines | 100% | 99.05% | 95% |

> **TMDB-REQ-5 的意義**：缺少的分支是 `import.meta.env.VITE_TMDB_API_KEY ?? ''` 的 `''`，也就是「完全沒有設定環境變數」。這正是大多數人第一次執行網站時的狀態，推薦區塊必須顯示「需要設定 key」，而不是發出沒有 key 的請求。測試中用 `vi.stubEnv('VITE_TMDB_API_KEY', undefined)` 明確清除變數，所以即使開發者自己的 `.env.local` 有 key，結果也不會改變。

#### 5.2.2 變異測試

| 變異體 | 植入的錯誤 | 結果 | 抓到它的測試 |
|---|---|---|---|
| R7 | 401 歸類為 `network` | 被殺死 | EP-TMDB-3 |
| T1 | 404 歸類為 `network` | 被殺死 | EP-TMDB-2 |
| T2 | 429 歸類為 `network` | 被殺死 | EP-TMDB-4 |
| T3 | 不檢查 key 是否為空 | 被殺死 | EP-TMDB-7、TMDB-REQ-5 |
| T4 | 不檢查 HTTP 狀態，錯誤回應也當成資料 | 被殺死 | EP-TMDB-2～4、EP-TMDB-6 |
| T5 | 網路錯誤歸類為 `not_found` | 被殺死 | EP-TMDB-5、EP-TMDB-6 |
| T6 | `/find` 查無結果歸類為 `network` | 被殺死 | EP-TMDB-2 |
| T7 | `/find` 取最後一筆 | 被殺死 | TMDB-MAP-1 |
| T8 | 不檢查 `/find` 的回應格式 | 被殺死 | EP-TMDB-6 |
| T9 | 不檢查推薦清單的回應格式 | 被殺死 | EP-TMDB-6 |
| T10 | 年份多取到月份 | 被殺死 | TMDB-MAP-2 |
| T11 | 海報少了網址前綴 | 被殺死 | TMDB-MAP-2 |
| T12 | 沒有海報時回傳空字串而不是 `null` | 被殺死 | TMDB-MAP-4 |
| T13 | `imdb_id` 為空字串時保留空字串 | 被殺死 | TMDB-MAP-7 |
| T14 | 請求第 2 頁 | 被殺死 | TMDB-REQ-2 |
| T15 | `/find` 少了 `external_source` | 被殺死 | TMDB-REQ-1 |
| T16 | 沒有環境變數時用預設 key | 被殺死 | TMDB-REQ-5 |
| T17 | key 的參數名稱寫錯（`apikey`） | 被殺死 | TMDB-REQ-1～4 |
| T18 | 沒有對應 TMDB 評分 | 被殺死 | TMDB-MAP-2 |

**變異分數：19 / 19。** T16 只有 TMDB-REQ-5 抓得到，代表補測不只提高覆蓋率，也確實擋住了一種錯誤。

### 5.3 階段 3：`services/recommend.ts`

測試位於 `src/services/recommend.test.ts`，編號見 2.4 節與 3.4 節。

| 階段 | 動作 | 結果（本機） |
|---|---|---|
| Red | 建立空殼 `getRecommendations`（只會丟出 `not implemented`），以及型別 `TmdbClient`、`RecommendInput`、`RecommendResult`；寫 23 個測試 | **23 個全部失敗**，失敗原因都是 `not implemented`；原有 513 個仍全部通過。Lint 與型別檢查通過 |
| Green | 實作 `getRecommendations`：沿用階段 1 的 `pickSeeds`、`rankCandidates`、`selectUnknown`，以及階段 2 的 TMDB 用戶端；依序發出請求，`no_key`、`invalid_key`、`rate_limited` 立刻停止 | **第一次執行 23 個全部通過**；全部 536 個通過 |
| 補測 | 覆蓋率顯示 `services/recommend.ts` 的 Functions 只有 71.42%：真實用戶端轉接 `fetchRecommendations`、`fetchImdbId` 的兩個函式從未執行（EP-REC-10 在第一個請求就停止）。新增 REC-REAL-1 | 24 個全部通過；全部 537 個通過；四項覆蓋率 100% |
| Refactor | 步驟 ② 中「查種子失敗」與「查推薦失敗」的處理完全相同，合併成一段：查種子失敗時直接把失敗結果當作推薦結果處理 | 仍全部通過；受影響的變異體重新執行，見 5.3.2 |
| 變異測試 | 20 個變異體，Refactor 後再執行 4 個，見 5.3.2 | **全部被殺死** |

23 個測試的組成：EP-REC 19 個（EP-REC-4、EP-REC-5、EP-REC-9 各 2 個；EP-REC-7、EP-REC-8 分別在查種子、查推薦、查 IMDb ID 三個步驟各測一次，共 6 個）、BVA-LIMIT-4 1 個、BVA-LOOKUP 3 個。

測試替身：

| 替身 | 種類 | 用途 |
|---|---|---|
| `fakeTmdb(data)` | Fake ＋ Spy | 依表格回答三種請求（表格中沒有的種子查 TMDB ID 時回傳 `not_found`；沒有指定的推薦回傳空清單；沒有指定的候選片，IMDb ID 由 TMDB ID 推算，例如 201 → `tt0000201`），並把每個請求記在 `calls`，用來驗證「沒有發出請求」「第 11 部不查」「失敗後不再發請求」 |
| `vi.fn()` 當作 `fetch` | Spy | EP-REC-10 使用真的 TMDB 用戶端，確認沒有 key 時完全不呼叫 `fetch` |

EP-REC-7、EP-REC-8 的驗證方式：失敗的那個請求必須是 `calls` 的最後一筆，而且只出現一次，代表之後沒有再發出任何請求，也沒有重試。

REC-REAL-1（補測）不使用假用戶端，而是用真的 TMDB 用戶端加上一個依網址回應的 `fetch` Stub，走完一次完整流程，確認 `apiKey` 與 `fetchFn` 有傳到三種請求。

#### 5.3.1 覆蓋率

| 指標 | `src/services/recommend.ts`（補測前 → 後） | 整個專案 | 下限 |
|---|---|---|---|
| Statements | 95.83% → **100%** | 98.1% | 95% |
| Branches | 100% | 94.89% | 90% |
| Functions | 71.42% → **100%** | 98.89% | 95% |
| Lines | 94.59% → **100%** | 99.09% | 95% |

#### 5.3.2 變異測試

| 變異體 | 植入的錯誤 | 結果 | 抓到它的測試 |
|---|---|---|---|
| R8 | 沒有種子時仍然發請求 | 被殺死 | EP-REC-2 |
| R4 | 查 IMDb ID 的上限 20 改成 21（改在 `lib/recommend.ts`） | 被殺死 | EP-REC-9、BVA-LOOKUP-2 |
| R3s | 顯示上限 10 改成 11（改在 `lib/recommend.ts`，由流程測試觀察） | 被殺死 | BVA-LIMIT-4 |
| S1 | 沒有查詢次數上限 | 被殺死 | EP-REC-9、BVA-LOOKUP-2 |
| S2 | 次數上限的判斷 `===` 改成 `>` | 被殺死 | EP-REC-9、BVA-LOOKUP-2 |
| S3 | 湊滿 10 部後仍繼續查 | 被殺死 | BVA-LIMIT-4 |
| S4 | 不比對待看清單 | 被殺死 | EP-REC-11 |
| S5 | 種子的 TMDB ID 沒有傳給排序 | 被殺死 | BVA-LOOKUP-3 |
| S6 | 查種子遇到必須停止的錯誤時不停止 | 被殺死 | EP-REC-7、EP-REC-8、EP-REC-10 |
| S7 | 查推薦遇到必須停止的錯誤時不停止 | 被殺死 | EP-REC-7、EP-REC-8 |
| S8 | 查 IMDb ID 遇到必須停止的錯誤時不停止 | 被殺死 | EP-REC-7、EP-REC-8 |
| S9 | `rate_limited` 不算必須停止的錯誤 | 被殺死 | EP-REC-8 |
| S10 | 查種子的網路錯誤沒有記下 | 被殺死 | EP-REC-5 |
| S11 | 查推薦的網路錯誤沒有記下 | 被殺死 | EP-REC-5 |
| S12 | 所有種子都失敗時仍回傳成功 | 被殺死 | EP-REC-5 |
| S13 | 只要有一個網路錯誤就整體失敗 | 被殺死 | EP-REC-4 |
| S14 | 失敗的 IMDb ID 查詢不計入上限 | 被殺死 | EP-REC-9 |
| S15 | 所有已看的片都當作種子 | 被殺死 | EP-REC-1、EP-REC-2 |
| S16 | 推薦請求沒有帶入 `apiKey`、`fetchFn` | 被殺死 | REC-REAL-1 |
| S17 | IMDb ID 請求沒有帶入 `apiKey`、`fetchFn` | 被殺死 | REC-REAL-1 |

Refactor 後，步驟 ② 的程式改變了，所以對新的程式重新植入：

| 變異體 | 植入的錯誤 | 結果 | 抓到它的測試 |
|---|---|---|---|
| S5 | 種子的 TMDB ID 沒有傳給排序 | 被殺死 | BVA-LOOKUP-3 |
| S6＋7 | 查種子或查推薦遇到必須停止的錯誤時不停止 | 被殺死 | EP-REC-7、EP-REC-8、EP-REC-10 |
| S10＋11 | 種子的網路錯誤沒有記下 | 被殺死 | EP-REC-5 |
| S18 | 查不到種子時仍然查推薦 | 被殺死 | EP-REC-3、EP-REC-5、EP-REC-7、EP-REC-8 |

**變異分數：20 / 20；Refactor 後 4 / 4。** S16、S17 只有 REC-REAL-1 抓得到，和階段 2 的 TMDB-REQ-5 一樣，是由覆蓋率發現、又被變異測試證明有用的補測。

### 5.4 階段 4：hook 與畫面

測試位於 `src/hooks/useRecommendations.test.ts`（UREC）與 `src/components/Recommend.integration.test.tsx`（RECI），編號見 2.5 節。

| 階段 | 動作 | 結果（本機） |
|---|---|---|
| Red | 建立空殼 `useRecommendations`（固定回傳 `idle`、`request` 不做事）與 `RecommendSection`（不顯示任何東西），並接到 `App`；新增 MSW 的 TMDB 模擬伺服器 `src/test/tmdbServer.ts`；寫 13 個 hook 測試與 13 個整合測試 | **25 個失敗、1 個通過**；原有 537 個仍全部通過。Lint 與型別檢查通過 |
| Green | 實作 `useRecommendations`：有沒有 key 決定初始狀態（`no_key`／`idle`）；`request` 用 `useRef` 擋住重複請求，結果轉成 `ready`／`failed`／`no_key`；`ready` 的清單每次 render 都用 `selectUnknown` 對照目前的已看與想看清單重新過濾，所以「Plan it」或從別處加入的片會立刻消失。實作 `RecommendSection`（1.5 節的五種狀態與訊息、`role="alert"`、`aria-busy`）、頁尾的 TMDB 出處（`site.tmdb`），並接到 `App` | **564 個測試全部通過**（原有 537 ＋ 新增 27）；Lint 與型別檢查通過 |
| Green（測試修正） | RECI-8 在綠燈第一次執行時失敗。加探針後發現 `requests=4 plans=2`：MSW 回答得太快，第二次點擊時第一輪已經結束，所以查了兩輪。這是**測試的假設錯了**，不是程式錯：測試想驗證「查詢中再點一次」，卻沒有讓請求真的停在查詢中。修正：在 `tmdbServer.ts` 加入 `tmdbHold()`，讓 TMDB 請求先記錄、再等待放行；測試等到第一個請求送出後再點第二次，然後放行 | RECI-8 通過 |
| Green（覆蓋率補測） | 覆蓋率顯示 `RecommendSection` 為 96.15％ 敘述／96.77％ 分支，未覆蓋的是「Plan it」的防重複點擊。補上 **RECI-10**：讓 OMDb 回應停住，點兩次「Plan it」，只能加入一次、不能出現錯誤 | 覆蓋率 100％ |
| Refactor | `Suggestion` 原本同時用 `useRef` 與 `pending` 狀態防重複點擊。點擊是離散事件，React 會在下一次點擊前把 `disabled` 套用上去，所以 ref 是多餘的，移除後只留 `disabled={pending}`。RECI-10 在 Refactor 前後都通過 | 564 個測試全部通過 |
| Green（變異測試補測） | 變異測試有 2 個存活（見下表），在 RECI-8 加上「查詢中按鈕為 disabled」、在 RECI-4 加上「再按一次 Get recommendations 會清掉儲存失敗的訊息」 | 564 個測試全部通過；2 個存活的變異都被殺死 |

**為什麼這一階段的空殼不丟出 `not implemented`**：hook 與元件會在 `App` 裡執行，如果丟出錯誤，整個頁面都無法顯示，原有的 537 個測試（包含其他功能的整合測試）都會一起失敗，紅燈就無法證明「只有新功能還沒做」。所以空殼改成「不做事」：hook 固定回傳 `idle`，元件不顯示任何東西。失敗原因因此是斷言失敗，而不是 `not implemented`：

| 失敗原因 | 數量 | 說明 |
|---|---|---|
| `TestingLibraryElementError` | 13 | 整合測試：找不到「Recommended for you」區塊或頁尾的 TMDB 出處 |
| `AssertionError` | 12 | hook 測試：狀態一直是 `idle`，`recommend` 沒有被呼叫 |

紅燈時通過的 1 個是 **UREC-2**（有 key 時一開始是 `idle`、不會自動查詢）：空殼本來就回傳 `idle` 且不查詢，與規格相同。

測試替身：

| 替身 | 種類 | 用途 |
|---|---|---|
| `recommend`、`hasKey`（注入 hook） | Stub ＋ Spy | 控制推薦流程的結果與是否有 key，並記錄呼叫次數與參數 |
| `deferred()` | — | 讓推薦流程停在「查詢中」，用來驗證 `loading` 狀態與重複點擊（UREC-3、UREC-5） |
| `src/test/tmdbServer.ts` | Fake（MSW） | 整合測試用的 TMDB 伺服器：依表格回答三種請求，記錄每個請求（`tmdbRequests`），可強制回傳 401、429 或網路錯誤（`tmdbFails`），可替換推薦清單（`tmdbRecommends`），可讓請求停住直到放行（`tmdbHold`，綠燈時加入，見上方「Green（測試修正）」） |

整合測試在每個測試前把 TMDB 的 handler 加到既有的 OMDb 模擬伺服器（`server.use(...tmdbHandlers)`），不需要修改 `omdbServer.ts`。其他功能的整合測試沒有加入 TMDB 的 handler，加上 `onUnhandledRequest: 'error'`，如果開啟頁面時誤發 TMDB 請求，那些測試也會失敗。

#### 5.4.1 覆蓋率

| 檔案 | Statements | Branches | Functions | Lines |
|---|---|---|---|---|
| `src/hooks/useRecommendations.ts` | 100% | 100% | 100% | 100% |
| `src/components/RecommendSection.tsx`（補 RECI-10 前 → 後） | 96.15% → **100%** | 96.77% → **100%** | 100% | 100% |
| `src/components/Footer.tsx` | 100% | 100% | 100% | 100% |
| 整個專案（下限 95／90／95／95） | 98.18% | 95.63% | 98.95% | 99.13% |

#### 5.4.2 變異測試

做法與前幾個階段相同：每次只改一處原始碼，執行對應的測試檔，看是否有測試失敗。hook 的變異只跑 `useRecommendations.test.ts`，元件與頁尾的變異只跑 `Recommend.integration.test.tsx`。

| 編號 | 變異 | 第一次結果 | 補測後 | 殺死它的測試 |
|---|---|---|---|---|
| R9 | 清單不依目前的已看與想看清單重新過濾（「Plan it」成功後卡片不消失） | 被殺死 | — | UREC-4 |
| R-H1 | 拿掉防重複請求的 `busy` | 被殺死 | — | UREC-5 |
| R-H2 | 沒有 key 仍然查詢 | 被殺死 | — | UREC-1 |
| R-H3 | 沒有 key 也從 `idle` 開始 | 被殺死 | — | UREC-1 |
| R-H5 | 不比對想看清單 | 被殺死 | — | UREC-4 |
| R-H6 | 流程回傳的 `no_key` 被當成失敗 | 被殺死 | — | UREC-7 |
| R-H7 | 沒有 `loading` 狀態 | 被殺死 | — | UREC-3 |
| R-H8 | 查完後沒有解除 `busy`（之後再也不能查） | 被殺死 | — | UREC-8 |
| R-H9 | 預設的 `hasKey` 永遠為真 | 被殺死 | — | RECI-7 |
| R-C1 | 「Plan it」儲存中沒有 disabled | 被殺死 | — | RECI-10 |
| R-C2 | 查詢中「Get recommendations」沒有 disabled | **存活** | 被殺死 | RECI-8 |
| R-C3 | 儲存失敗沒有說明 | 被殺死 | — | RECI-4 |
| R-C4 | 不顯示 TMDB 的錯誤訊息 | 被殺死 | — | RECI-6 |
| R-C5 | 401 顯示成網路錯誤的訊息 | 被殺死 | — | RECI-6 |
| R-C6 | 沒有 key 仍顯示按鈕 | 被殺死 | — | RECI-7 |
| R-C7 | 沒有新片時不顯示訊息 | 被殺死 | — | RECI-7 |
| R-C8 | 沒有種子時不顯示提示 | 被殺死 | — | RECI-7 |
| R-C9 | 再按一次「Get recommendations」不清掉舊的儲存失敗訊息 | **存活** | 被殺死 | RECI-4 |
| R-F1 | 頁尾沒有 TMDB 聲明 | 被殺死 | — | RECI-9 |
| R-F2 | 頁尾的 TMDB 連結指向別處 | 被殺死 | — | RECI-9 |

**變異分數：第一次 18 / 20；補測後 20 / 20。**

- **R-C2 為什麼一開始存活**：hook 裡的 `busy` 已經擋住第二次請求，所以按鈕就算沒有 disabled，RECI-8 只檢查「只查一輪」仍然通過。但按鈕不能按是使用者看得到的行為（1.5 節），所以在 RECI-8 加上 `expect(askButton()).toBeDisabled()`。
- **R-C9 為什麼一開始存活**：沒有測試在儲存失敗後再按一次「Get recommendations」。RECI-4 改成在失敗後恢復 storage、再按一次，並檢查錯誤訊息消失。

#### 5.4.3 瀏覽器檢查

在 `npm run dev`（`localhost:5174`）手動確認：

| 項目 | 結果 |
|---|---|
| 沒有 `VITE_TMDB_API_KEY` | 顯示設定 key 的說明，沒有「Get recommendations」按鈕 |
| 頁尾 | 顯示 TMDB 出處連結與聲明文字，連結指向 `https://www.themoviedb.org/` |
| 手機寬度 375px | `scrollWidth` 為 375，沒有左右溢出 |

有 key 時的完整流程（查詢、卡片、「Plan it」）由階段 5 的 E2E 測試驗證。

### 5.5 階段 5：E2E

測試位於 `e2e/recommend.e2e.ts`，用 Puppeteer 操作建置後的網站（`vite build` ＋ `vite preview`）。TMDB 的請求在瀏覽器內被攔截，由 `e2e/support.ts` 依下表回答，不連網路、不使用真的 key。

| 編號 | 驗證 | 對應 |
|---|---|---|
| E2E-13 | 開啟頁面不發 TMDB 請求，並顯示尚未查詢的說明；按「Get recommendations」後依序發出 4 個請求、顯示兩張卡片（含年份與評分）；「Plan it」後卡片消失、想看清單變成 1；重新整理後想看清單仍是 1，沒有再發 TMDB 請求，並回到尚未查詢的說明 | 1.1、EP-UI-1、EP-UI-2 |
| E2E-14 | TMDB 回傳 401 → 顯示檢查 key 的訊息，沒有卡片 | EP-UI-5 |
| E2E-15 | 只用鍵盤（Tab、Enter）完成查詢與「Plan it」 | 1.5（無障礙） |
| E2E-16 | 390px 手機：沒有左右溢出，卡片在畫面內，區塊內文字對比 ≥ 4.5 | 1.5（版面） |

TMDB 測試資料（與整合測試的 `src/test/tmdbServer.ts` 相同）：

| 請求 | 回答 |
|---|---|
| `/find/tt0111161` | TMDB id 278 |
| `/movie/278/recommendations` | The Dark Knight（155，2008，8.5）、Inception（27205，2010，8.4） |
| `/movie/155/external_ids`、`/movie/27205/external_ids` | `tt0468569`、`tt1375666` |
| `image.tmdb.org` 的海報 | 本機產生的 SVG |
| `tmdb: { status: 401 }` | 所有 TMDB 請求都回傳該狀態碼 |

| 階段 | 動作 | 結果（本機） |
|---|---|---|
| Red | 在 `e2e/support.ts` 加入 TMDB 的攔截與測試資料（`openApp` 新增 `tmdb` 選項，`RequestLog` 新增 `tmdb`）；寫 E2E-13～16 | **4 個失敗**；原有 16 個 E2E 仍全部通過。Lint 與型別檢查通過 |
| Green | `e2e/setup/server.ts` 的建置環境變數加入假的 `VITE_TMDB_API_KEY`（與 OMDb 的假 key 並列），沒有修改任何 `src/` 的程式 | **20 個 E2E 全部通過**（原有 16 ＋ 新增 4）；Lint 與型別檢查通過 |
| Green（變異測試補測） | 變異 E1（開啟頁面就自動查詢）存活，見下表。在 E2E-13 加上「開啟頁面時與重新整理後，區塊顯示尚未查詢的說明」 | 20 個全部通過；E1 與新增的 E1b 都被殺死 |

**這一階段紅燈的失敗原因**：功能在階段 4 已經完成，E2E 失敗是因為 E2E 的建置（`e2e/setup/server.ts`）只放了假的 OMDb key，沒有 TMDB key，所以網站處於 `no_key` 狀態，沒有「Get recommendations」按鈕。這正是 E2E 要抓的問題：單元與整合測試都用注入或 `vi.stubEnv` 提供 key，只有真正建置出來的網站才會暴露「建置時沒有 key」。綠燈要做的是讓 E2E 建置帶入假的 TMDB key（與 OMDb 相同，透過環境變數傳入，優先於 `.env` 檔案，也避免本機真的 key 被打包進測試建置）。

| 失敗的測試 | 失敗原因 |
|---|---|
| E2E-13、E2E-14、E2E-16 | 等不到「Get recommendations」按鈕，30 秒逾時 |
| E2E-15 | 按了 80 次 Tab 都沒有到達「Get recommendations」 |

**本機執行 E2E 的注意事項**：`e2e/setup/server.ts` 用 `spawnSync('npx', …)` 與 `process.kill(-pid)`，只能在 Linux／macOS 執行（CI 使用 `ubuntu-latest`）。在 Windows 上驗證時使用一份暫存的設定（`shell: true`、用 `taskkill` 結束伺服器），沒有修改專案檔案；測試內容與 CI 執行的完全相同。

#### 5.5.1 變異測試

E2E 的變異測試改的是**產品程式**（`src/`），看 E2E 能不能抓到。挑選的是單元與整合測試看不到、只有在真的瀏覽器裡才會出現的問題（鍵盤操作、版面、對比），以及整條流程是否串起來。每個變異都重新建置網站，只執行 `e2e/recommend.e2e.ts`。

| 編號 | 變異 | 檔案 | 第一次結果 | 補測後 | 殺死它的測試 |
|---|---|---|---|---|---|
| E1 | 開啟頁面就自動查詢（`useEffect` 在掛載時呼叫 `request`） | `useRecommendations.ts` | **存活** | 被殺死 | E2E-13 |
| E1b | 清單一變就自動查詢（`useEffect` 依賴 `request`） | `useRecommendations.ts` | — | 被殺死 | E2E-13 |
| E2 | 401 當成網路錯誤 | `tmdb.ts` | 被殺死 | — | E2E-14 |
| E3 | 「Plan it」什麼都沒存 | `App.tsx` | 被殺死 | — | E2E-13、E2E-15 |
| E4 | 「Get recommendations」無法用 Tab 到達（`tabIndex={-1}`） | `RecommendSection.tsx` | 被殺死 | — | E2E-15 |
| E5 | 卡片最小寬度 420px，手機上不改成單欄 | `RecommendSection.tsx` | 被殺死 | — | E2E-16 |
| E6 | 卡片的年份與評分顏色太淡（`#3a3f55`） | `RecommendSection.tsx` | 被殺死 | — | E2E-16 |
| E7 | 評分門檻 7 改成 10（找不到種子） | `recommend.ts` | 被殺死 | — | E2E-13～16 |

**變異分數：第一次 6 / 7；補測後 8 / 8。**

- **E1 為什麼一開始存活**：網站載入時，已看清單要等 OMDb 補上電影資料後才出現，所以掛載時自動查詢拿到的是空清單，結果是 `no_seeds`，**一個 TMDB 請求都沒有發**。E2E-13 只檢查「沒有 TMDB 請求」，所以抓不到。但使用者看得到差別：一打開頁面就看到「Rate a few films 7 or higher」，而不是尚未查詢的說明。補上檢查區塊文字後，E1 被殺死。
- **E1b** 是 E1 的另一種寫法：等清單載入後才查詢，會真的發出 TMDB 請求，所以 E2E-13 的請求紀錄檢查就抓得到。

## 6. 總結

| 項目 | 結果 |
|---|---|
| 新增的測試 | 單元與整合 131 個（`lib` 38、TMDB 用戶端 42、推薦流程 24、hook 13、畫面整合 14），E2E 4 個 |
| 整個專案 | 單元與整合 564 個、E2E 20 個，全部通過 |
| 覆蓋率 | 推薦功能的 5 個程式檔四項都是 100%；整個專案 98.18% / 95.63% / 98.95% / 99.13% |
| 變異測試 | 83 個（16 ＋ 19 ＋ 20 ＋ 20 ＋ 8，另有階段 3 Refactor 後重跑的 4 個）；第一次存活 4 個（R6b、R-C2、R-C9、E1），補測後全部被殺死 |
| CI | 5 個紅燈 commit 都只在預期的步驟失敗，5 個綠燈 commit 兩個 job 都通過 |

### 6.1 由覆蓋率與變異測試補上的測試

| 測試 | 怎麼發現的 | 擋住的錯誤 |
|---|---|---|
| EP-EXCL-6 | 變異體 R6b 存活 | 舊資料中大寫的 IMDb ID 沒被排除 |
| TMDB-REQ-5 | 覆蓋率（Branches 96.77%） | 沒有環境變數時使用預設 key（T16） |
| REC-REAL-1 | 覆蓋率（Functions 71.42%） | 真的用戶端轉接錯誤（S16、S17） |
| RECI-10 | 覆蓋率（96.15% / 96.77%） | 「Plan it」儲存中可以再按（R-C1） |
| RECI-8 補 disabled 檢查 | 變異體 R-C2 存活 | 查詢中按鈕沒有停用 |
| RECI-4 補重新查詢 | 變異體 R-C9 存活 | 舊的儲存失敗訊息一直留著 |
| E2E-13 補畫面文字檢查 | 變異體 E1 存活 | 開啟頁面就自動查詢 |

### 6.2 已知限制

- **TMDB key 會被打包進前端**：與 OMDb key 相同，沒有後端時無法避免，請使用專用的 key。
- **一次推薦最多約 26 個請求**：種子片多、推薦重疊少時，查 IMDb ID 的 20 次上限可能不夠湊滿 10 部，這時就以已有的結果為準（BVA-LOOKUP）。
- **推薦不存檔**：重新整理後要再按一次；這是設計決定（1.3），不是錯誤。
- **E2E 只能在 macOS 與 Linux 執行**：`e2e/setup/server.ts` 以 `npx` 與 process group 啟動、結束伺服器。本功能在 Windows 上以暫存的設定驗證（5.5），正式紀錄以 CI（Linux）為準。
