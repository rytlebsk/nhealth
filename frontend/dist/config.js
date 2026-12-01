// Switch mock to false after implementing the API contract in README.md.
// perPage: /api/comics 每頁筆數（1–100），網址 ?per_page= 可覆寫。
// apiBase: 前端由後端一起送出，API 在同一個網址的 /api 底下。
window.MOYE_CONFIG = {
  mock: false,
  apiBase: "/api",
  perPage: 25,
};
