# 澎湖按摩區域分布

馬公與湖西一帶按摩／養生店家的公開分布地圖。純前端,可直接部署到 GitHub Pages。

## 結構

```
index.html        頁面
assets/app.js     地圖邏輯
data/shops.json   店家資料（唯一要維護的檔案）
```

## 新增 / 修改商家

只要編輯 `data/shops.json`,加一筆物件:

```json
{
  "id": 30,
  "name": "店名",
  "type": "中式養生",
  "services": ["腳底按摩", "全身推拿"],
  "price": "NT$600–1,200",
  "minPrice": 600,
  "address": "澎湖縣馬公市…",
  "lat": 23.5700,
  "lng": 119.5700,
  "phone": "06-9000000",
  "hours": "10:00–22:00",
  "confirmed": true,
  "updatedAt": "2026-06-30"
}
```

- `id`:不重複的整數,給一個沒用過的數字即可。
- `type`:`飯店SPA` / `中式養生` / `泰式按摩` / `視障按摩` / `個人工作室`,五選一。
- `minPrice`:最低價(數字),用於價格篩選與統計;不公開填 `null`。
- `lat` / `lng`:Google Maps 點右鍵「這是哪裡」即可複製座標。
- `confirmed`:`true` 實址確認、`false` 座標待校正(地圖會標記提醒)。
- `phone` / `hours`:留空字串時詳細面板自動隱藏該行。

## 本機預覽

```bash
cd penghu-massage
python3 -m http.server 8000
# 開 http://localhost:8000
```

（用 `file://` 直開會因瀏覽器安全限制讀不到 JSON,務必起本機伺服器。）

## 部署 GitHub Pages

1. 推到 GitHub repo。
2. Settings → Pages → Source 選 `main` 分支根目錄。
3. 等網址生成即可公開瀏覽。

## 說明

本地圖僅收錄公開可得的店家客觀資訊(店名、服務、地址、價格區間)。座標標記為人工整理,部分標「座標待校正」者位置為估計值。
