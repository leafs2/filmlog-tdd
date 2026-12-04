# 「願望清單與狀態轉移機制」功能：軟體測試紀錄

分支：`feat/watchlist-transition`

## 1. 目前狀態

### 1.1 CI 結果

GitHub Actions，commit `298b9de`：[執行紀錄](https://github.com/chenboyu1/filmlog-tdd/actions/runs/47366785119)，兩個 job 皆通過。

| 項目 | 結果 |
|---|---|
| Lint、型別檢查、Build | 通過 |
| 單元＋整合測試（Vitest） | **433 / 433 通過**，其中本功能新增 72 個（待看清單與狀態轉移 57 個、IMDb ID 驗證 15 個） |
| E2E 測試（Puppeteer） | **16 / 16 通過**，其中本功能新增 2 個 |

覆蓋率（commit `b81803c`，[執行紀錄](https://github.com/chenboyu1/filmlog-tdd/actions/runs/47319046182)；之後新增的 ID 驗證尚未重新記錄）：

| 項目 | 結果 | 下限 |
|---|---|---|
| Statements | 97.88%（973 / 994） | 95% |
| Branches | 94.35%（669 / 709） | 90% |
| Functions | 98.83%（338 / 342） | 95% |
| Lines | 98.99%（790 / 798） | 95% |

覆蓋率是整個專案的數字，不是只計算本功能。

### 1.2 紅燈與綠燈

| 階段 | commit | 單元＋整合 | E2E |
|---|---|---|---|
| 待看清單畫面：Red | `b1b699a` | 9 失敗、409 通過 | 2 失敗、14 通過 |
| 待看清單畫面：Green | `b81803c` | 418 通過 | 16 通過 |
| IMDb ID 驗證：Red | `b5be7a6` | 12 失敗、421 通過（本功能 12 失敗、3 通過） | 未記錄 |
| IMDb ID 驗證：Green | `298b9de` | 433 通過 | 16 通過 |

## 2. 功能範圍

| 檔案 | 內容 |
|---|---|
| `src/services/watchlist.ts` | 讀取、新增（含 IMDb ID 驗證）、移除待看清單；`markAsWatched` |
| `src/hooks/useLibrary.ts` | 同時管理已看與待看清單，數量由清單推算 |
| `src/components/Header.tsx` | To Watch 數量標記 |
| `src/components/ToWatchSection.tsx` | 待看清單畫面、「Mark as watched」與「Remove」按鈕 |
| `src/components/PlanFilmDialog.tsx` | 搜尋電影並加入待看清單 |
| `src/hooks/useMovies.ts` | 新增 `receiveMovie`，接收從待看清單移入的電影 |

待看清單存在 `localStorage` 的 `filmlog:watchlist`，已看清單沿用 `filmlog:movies`。

## 3. 狀態轉移

一部電影有三種狀態：不在清單、待看、已看。

| 目前狀態 | 操作 | 結果 | 測試 |
|---|---|---|---|
| 不在清單 | 加入待看（輸入有效） | 待看，以小寫 `tt…` ID 儲存 | WL-5、EP-WID-1～4、BVA-WID-2～3 |
| 不在清單 | 加入待看（輸入無效） | 拒絕（`invalid`），不寫入 | EP-WID-5～9、BVA-WID-1、4 |
| 待看 | 再次加入（含大小寫、網址等不同寫法） | 拒絕（`duplicate`） | WL-7、EP-WID-10 |
| 已看 | 加入待看 | 拒絕（`already_watched`） | WL-8、EP-WID-11 |
| 待看 | 移除 | 不在清單 | WL-10 |
| 不在清單 | 移除 | 視為成功，資料不變 | WL-11 |
| 待看 | 標記已看 | 已看 | TR-1、LIB-4 |
| 不在待看 | 標記已看 | 失敗（`missing`），不寫入 | TR-10、LIB-10 |
| 同時在兩份清單（過期資料） | 標記已看 | 只清掉待看項目，保留原紀錄 | TR-13、LIB-11 |
| 待看 | 標記已看，但存檔失敗 | 維持待看 | TR-15、TR-16、LIB-9 |

重複與已看過的判斷，都是使用整理後的 ID。

## 4. 測試案例

### 4.1 服務層（`src/services/watchlist.test.ts`）

| 類別 | 編號 | 驗證重點 |
|---|---|---|
| 讀取 | WL-1～4 | 空清單、損毀資料、儲存空間被封鎖、不影響已看清單 |
| 新增 | WL-5～9 | id 與日期、重複、已看過、存檔失敗 |
| 移除 | WL-10～12 | 只移除指定項目、已不存在、存檔失敗 |
| 轉移 | TR-1～9 | 搬移、id、欄位保留與預設值、總數不變、讀取最新資料 |
| 不重複 | TR-10～14 | 找不到、重複點擊、同時呼叫、過期項目、逐一搬移 |
| 失敗處理 | TR-15～17 | 兩邊存檔失敗、還原、儲存空間被封鎖 |

IMDb ID 驗證的測試放在 `src/services/watchlist.imdbId.test.ts`，見第 5 節。

### 4.2 Hook（`src/hooks/useLibrary.test.ts`）

| 編號 | 驗證重點 |
|---|---|
| LIB-1～3 | 載入狀態、載入失敗、只載入一次 |
| LIB-4～8 | 跨清單搬移、保留 OMDb 資料、數量同步、不重複 |
| LIB-9～11 | 失敗、找不到、早已看過 |
| LIB-12～14 | 連點只執行一次、失敗後可重試、同時搬移不同電影 |

### 4.3 頁首（`src/components/Header.watchlist.test.tsx`）

HDR-1～5：兩個數量各自正確、不互換、顯示 0、跟著更新、保留觀看時數。

### 4.4 畫面整合測試（`src/components/Watchlist.integration.test.tsx`）

| 編號 | 驗證重點 |
|---|---|
| WLI-1～2 | 空清單、顯示已存的電影與數量 |
| WLI-3～4 | 搜尋加入、兩份清單中的電影不可重選 |
| WLI-5～6 | 標記已看後兩邊同步、重新開啟後仍在 |
| WLI-7 | 存檔失敗時顯示訊息，資料不動 |
| WLI-8 | 移除不會變成已看 |
| WLI-9 | 用「Add film」記錄待看電影時，從待看清單移除 |

### 4.5 E2E（`e2e/watchlist.e2e.ts`）

| 編號 | 驗證重點 |
|---|---|
| E2E-11 | 加入待看、標記已看，重新整理後仍在 |
| E2E-12 | 390px 手機：不橫向溢出、頁首標記不換行、文字對比 ≥ 4.5:1 |

## 5. 待看清單 IMDb ID 驗證：EP／BVA → 紅燈 → 綠燈

### 5.1 需求

`addToWatchlist(輸入)` 原本不檢查內容，任何字串都會存入。需求：

- 接受的格式與「Add film」相同：`tt` 加 7 或 8 位數字，或 IMDb 影片網址；忽略前後空白與大小寫。
- 一律以小寫的 `tt…` ID 儲存。
- 其他輸入回傳 `{ ok: false, reason: 'invalid' }`，不寫入。
- 重複與已看過的判斷使用整理後的 ID。

### 5.2 等價劃分（EP）

| 編號 | 類別 | 代表值 | 預期結果 |
|---|---|---|---|
| EP-WID-1 | 有效：單純 ID | `tt0468569` | 儲存 `tt0468569` |
| EP-WID-2 | 有效：IMDb 網址 | `https://www.imdb.com/title/tt0468569/` | 儲存 `tt0468569` |
| EP-WID-3 | 有效：大寫 | `TT0468569` | 儲存 `tt0468569` |
| EP-WID-4 | 有效：前後空白 | `  tt0468569  ` | 儲存 `tt0468569` |
| EP-WID-5 | 無效：空字串 | `""` | `invalid` |
| EP-WID-6 | 無效：只有空白 | `"   "` | `invalid` |
| EP-WID-7 | 無效：前綴錯誤 | `nm0000138` | `invalid` |
| EP-WID-8 | 無效：含非數字 | `tt04685a9` | `invalid` |
| EP-WID-9 | 無效：其他網站 | `https://www.themoviedb.org/movie/155` | `invalid` |
| EP-WID-10 | 整理後與待看清單重複 | `TT0468569` | `duplicate` |
| EP-WID-11 | 整理後已在已看清單 | `tt0468569` 的網址 | `already_watched` |

### 5.3 邊界值分析（BVA）

有效的數字位數為 7～8。

| 編號 | 位數 | 測試值 | 預期結果 |
|---|---|---|---|
| BVA-WID-1 | 6（下限 − 1） | `tt123456` | `invalid` |
| BVA-WID-2 | 7（下限） | `tt1234567` | 儲存 |
| BVA-WID-3 | 8（上限） | `tt12345678` | 儲存 |
| BVA-WID-4 | 9（上限 + 1） | `tt123456789` | `invalid` |

### 5.4 TDD 執行過程

測試位於 `src/services/watchlist.imdbId.test.ts`，編號與上表相同。

| 步驟 | commit | 內容 | CI 結果 |
|---|---|---|---|
| 1. 分析 | `8ea58d2` | 寫下 5.1～5.3 | （與步驟 2 一起推送） |
| 2. 紅燈 | `b5be7a6` | 依分析寫 15 個測試 | [失敗](https://github.com/chenboyu1/filmlog-tdd/actions/runs/47366285098)：本功能 12 失敗、3 通過；全部 12 失敗、421 通過 |
| 3. 綠燈 | `298b9de` | 加入驗證 | [通過](https://github.com/chenboyu1/filmlog-tdd/actions/runs/47366785119)：單元與整合 433 / 433，E2E 16 / 16 |

紅燈時通過的 3 個（EP-WID-1、BVA-WID-2、BVA-WID-3）是原本就能儲存的有效 ID。紅燈時型別檢查與 Lint 通過，失敗來自測試本身。

重構：實作直接沿用「Add film」的 `parseImdbId`，沒有另做重構。

### 5.5 測試結果

| 編號 | 紅燈 | 綠燈 |
|---|---|---|
| EP-WID-1 | 通過 | 通過 |
| EP-WID-2～11 | 失敗 | 通過 |
| BVA-WID-1 | 失敗 | 通過 |
| BVA-WID-2、3 | 通過 | 通過 |
| BVA-WID-4 | 失敗 | 通過 |

## 6. 植入錯誤檢查

在暫時副本中植入錯誤，確認測試會失敗（只執行服務與 Hook 的測試，使用暫代的測試執行器，不是 Vitest）。

| 植入的錯誤 | 抓到的測試 |
|---|---|
| 拿掉存檔失敗時的還原 | TR-16 |
| 拿掉連點防護 | LIB-12 |
| 拿掉重複檢查 | TR-13 |

## 7. 已知限制

- 「Add film」後若待看清單存檔失敗，該片會同時留在兩份清單；之後按「Mark as watched」可清掉。
- 現有畫面的「Add to watchlist」按鈕與「Your watchlist is empty」指的是已看清單，容易和 To Watch 混淆。
- 待看清單不受搜尋、篩選與排序影響。
- 版面只由 E2E 自動量測，尚未人工目視檢查。

## 8. 開發方式說明

- 先寫測試，再寫實作。儲存、`useLibrary` 與頁首的三個實作 commit 是完成後才拆分的，時間戳記不代表逐步開發的順序；待看清單畫面則是先推送失敗測試、由 CI 確認紅燈後才寫實作。
- IMDb ID 驗證依序完成分析、紅燈、綠燈三個 commit，每一步都有對應的 CI 紀錄。
- 測試與實作由 AI（Claude）協助撰寫。

## 9. 如何執行

```bash
npm install
npm test
npm run lint
npm run build
npm run test:e2e
```
