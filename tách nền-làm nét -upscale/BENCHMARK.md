# Kiểm thử Asset Engine V2

Ngày kiểm thử 03/12/2026 trên Windows 10 build 19045, Radeon RX 7800 XT, ONNX Runtime DirectML 1.24.4. Các lượt GPU chạy tuần tự và giữ nguyên safeguard.

## Benchmark cùng nguồn

Fixture nhân tạo `smooth-motion.gif` có 3 frame RGBA 72×54, thời lượng 70/120/90 ms và dịch chuyển 2 px giữa các frame. Bảng dùng số đo từ `benchmark_assets.py`. Thời gian bao gồm khởi động tiến trình. RAM là Working Set đỉnh của tiến trình pipeline được đo, chưa tính tiến trình DirectML con. VRAM là mức dedicated cao nhất quan sát được trên các adapter Windows, gồm cả tiến trình ngoài tool.

| Lượt | Backend upscale | Thời gian | RAM | VRAM | Frame | Thời lượng |
|---|---|---:|---:|---:|---:|---:|
| Legacy | System.Drawing CPU | 0,865 s | 84,4 MiB | — | 3 | 280 ms |
| Balanced | DirectML, AnimeSharp | 5,463 s | 386,6 MiB | 1,47 GiB | 3 | 280 ms |
| Balanced + nội suy 2× | DirectML, AnimeSharp + optical flow CPU | 4,452 s | 390,5 MiB | 1,47 GiB | 5 | 280 ms |
| Ultra | DirectML, AnimeSharp | 4,243 s | 397,7 MiB | 1,47 GiB | 3 | 280 ms |

Ba lượt V2 trên đạt QA. Bộ file V2 trước khi thêm báo cáo chiếm lần lượt 110.314, 151.815 và 288.233 byte. Các lượt rất ngắn có sai số khởi động nên bảng dùng để xác nhận đường chạy, không dùng để xếp hạng tốc độ giữa profile.

## Các lượt kiểm chứng khác

- **Zombie/walk.gif nguyên bản**, nền hồng, 30 frame. Pixel-Art CPU xuất 30 frame, 3.000 ms, QA PASS. Pipeline ghi 3,115 s.
- **Portal/opening.gif**, trích frame 1 và 13 rồi thu xuống 192×108 để giảm tải benchmark. Balanced dùng BiRefNet-lite CPU và AnimeSharp DirectML. Xuất đúng 2 frame và 230 ms với peak dedicated 1,47 GiB. Hai frame báo leakage 0 và khoảng 1,36% theo phép đo của tool. Bộ nội suy giữ thời lượng/frame gốc ở đoạn đổi độ phủ mạnh.
- **UltraSharp DirectML 4×**, fixture nhân tạo trên. Tạo 6 frame nội suy bằng optical flow CPU, 9 frame runtime, giữ 280 ms, QA PASS. Pipeline ghi 1,380 s và peak dedicated 1,44 GiB.
- **Preview offline**, Playwright với Chromium qua `file://`. Đã kiểm tra ở 1280×850 và 390×844, gồm ảnh nguồn/runtime, playback, bước frame, bật alpha, hiện pivot, chuyển sang frame gốc và đọc RGBA.
- Các test đơn vị kiểm tra nền đen, foreground trùng màu nền, hạt rời nhỏ, nền gradient, chuyển động đột ngột, crop/atlas, thời lượng, ảnh trong suốt, khóa ngưỡng VRAM, timeout và fallback CPU. Các cảnh nền đen và gradient là dữ liệu tổng hợp.

Chưa chạy Windows ML trên Windows 10, RIFE NCNN thực tế, nhánh FP32 fallback với model tải về, hoặc benchmark GPU hàng loạt trên toàn bộ GIF nguồn. Các mức VRAM trên là số liệu mẫu, không phải mức tối đa đảm bảo.

## Lặp lại benchmark

```powershell
python .\benchmark_assets.py "D:\Assets\test.gif" --device gpu --output "D:\Assets\benchmark-v2"
python -m unittest -v test_asset_engine test_gpu_safeguard
```

Chạy từ thư mục tool. Runner lưu kết quả từng lượt và `benchmark.json`; thư mục đầu ra phải chưa tồn tại.
