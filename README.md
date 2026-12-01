# Mushroom Weather Station

Web tĩnh hiển thị **thời tiết theo khu vực** (Open-Meteo) và **số liệu cảm biến
ESP32-P4** đọc trực tiếp qua USB bằng Web Serial API. Không cần backend, không
cần API key, deploy lên Vercel không phải cấu hình gì.

## Tính năng

- Mở web là tự lấy **vị trí hiện tại của máy**: GPS/Wi-Fi của trình duyệt (cần
  bấm Cho phép), nếu bị từ chối thì đoán theo IP (cấp thành phố). Tên địa danh
  lấy từ BigDataCloud reverse-geocode.
- Tìm khu vực khác (Open-Meteo Geocoding); bấm 📍 để quay về vị trí hiện tại.
- Thời tiết hiện tại, biểu đồ 24 giờ (nhiệt độ / độ ẩm / khả năng mưa), dự báo 7 ngày.
- Cảm biến phòng nấm: độ ẩm, ánh sáng, CO₂, 2 nhiệt độ (DS18B20, DHT22), mỗi thẻ ghi tên cảm biến và chân GPIO — cập nhật real-time,
  có mũi tên tăng/giảm và nhãn ngưỡng.
- So sánh nhiệt độ / độ ẩm trong phòng và ngoài trời.
- **Cảnh báo cho nấm bào ngư trồng tại nhà** (sân thượng, ban công, sân nhỏ):

  | Chỉ số | Tốt | Chú ý | Nguy hiểm |
  |---|---|---|---|
  | Độ ẩm | 80–92 % | 70–80 % hoặc 92–95 % | < 70 % hoặc > 95 % |
  | CO₂ | < 1000 ppm | 1000–1500 ppm | > 1500 ppm |

  Báo khi 2 mẫu liên tiếp vượt ngưỡng; hết báo khi về hẳn mức tốt (trễ 1,5 % / 60 ppm,
  tránh nhấp nháy). Mỗi cảnh báo kèm cách xử lý, tiếng bíp (tắt được), thông báo hệ
  thống khi tab ẩn, và lịch sử cảnh báo. Ngưỡng sửa trong `alerts.js`.

## Kết nối ESP32-P4

1. Nạp firmware `esp32-mushroom-monitor` (in dòng `up_ms=... lux=... co2=...` ở 115200 baud).
2. Mở web bằng **Chrome hoặc Edge trên máy tính** (Web Serial không có trên Firefox/Safari/điện thoại).
3. Lần đầu: bấm **Kết nối ESP32-P4** → chọn cổng USB (ví dụ `USB-Enhanced-SERIAL CH343`).
4. Từ lần sau: cắm USB vào là web tự nhận và hiện số liệu.

Đóng Arduino Serial Monitor / script khác đang giữ cổng COM trước khi kết nối.

## Chạy local

```sh
python -m http.server 5173
# mở http://localhost:5173
```

Web Serial chỉ hoạt động trên `https://` hoặc `localhost`, nên không mở trực tiếp file `index.html`.

## Deploy lên Vercel

1. Push repo này lên GitHub.
2. Vercel → **Add New → Project** → import repo.
3. Framework Preset: **Other**, Build Command để trống, Output Directory để trống (`.`).
4. Deploy. Mỗi lần push lên `main`, Vercel tự deploy lại.

## Cấu trúc

| File | Nội dung |
|---|---|
| `index.html` | Bố cục trang |
| `style.css` | Giao diện (dark, responsive) |
| `weather.js` | Gọi Open-Meteo forecast + geocoding, vẽ biểu đồ |
| `sensor.js` | Web Serial: tự kết nối, parse dòng serial, thẻ cảm biến, so sánh |

Dữ liệu thời tiết: [Open-Meteo](https://open-meteo.com/) (CC BY 4.0).
