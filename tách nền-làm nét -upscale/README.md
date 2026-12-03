# ZoomBurst Asset Engine V2

Công cụ Windows xử lý GIF thành sprite RGBA. Mở **Run-Assets.bat**, kéo một hoặc nhiều GIF vào cửa sổ, chọn thư mục lưu, chọn profile rồi bấm **Bắt đầu**. Chọn cả thư mục sẽ quét các thư mục con. Kết quả được lưu vào một lượt chạy riêng trong `output/`.

## Cài đặt

Môi trường Python có đủ thư viện tiếp tục dùng được. Nếu chưa có, chạy lệnh sau từ thư mục này để tạo `.venv` Windows x64, cài PyTorch CPU và ONNX Runtime DirectML.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Setup-Assets.ps1 -Device GPU
```

Dùng `-Device CPU` cho máy không có DirectML. `-VerifyGif "D:\Assets\test.gif"` chạy xác minh bằng GIF bạn chọn. Tool kiểm tra SHA-256 của model và chỉ tải model khi cần. `models/` và `.venv/` được lưu cục bộ.

## Profile

| Profile | Mặc định | Dùng khi |
|---|---:|---|
| Fast | 2× | Muốn xử lý theo lô với mức khử nhiễu, tinh chỉnh alpha và khử viền nhẹ hơn. |
| Balanced | 2× | Muốn mặt nạ lai BiRefNet, tinh chỉnh alpha, khử viền màu và ổn định chuyển động. |
| Ultra | 4× | Muốn khử răng cưa và QA chặt hơn, kết hợp kết quả AI với resize bicubic theo độ lệch cục bộ. |
| Pixel-Art | 2× | Muốn giữ cụm pixel và alpha bằng nearest-neighbor với ảnh đã trong suốt hoặc nền màu tách được. |

Màu nền bỏ trống sẽ tự dò. Chọn màu để ghi đè. Với nền nhiều màu, pipeline dùng trimap từ segmentation và đánh dấu khi độ tin cậy của màu nền thấp. Có thể điều chỉnh khử nhiễu, khử viền, anti-alias, làm nét, padding, ổn định và QA trong giao diện. Mức `-1` và upscale `0` dùng thiết lập profile. `Runtime` nhận kích thước tối đa như `512x512` và giữ tỷ lệ ảnh. Để trống để dùng kích thước crop sau upscale.

Nội suy mặc định tắt, bật 2× hoặc 4× độc lập với profile. Optical flow hai chiều chạy trên CPU và chỉ tạo frame ở các đoạn qua kiểm tra độ ổn định. Khoảng chuyển cảnh, đổi opacity đột ngột hoặc chuyển động thiếu tin cậy giữ nguyên thời lượng frame gốc. Có thể cấu hình RIFE v4 tương thích bằng `-RifeExe`, `-RifeModel` và `-RifeDevice CPU` hoặc `GPU`. Vulkan là tùy chọn riêng, giới hạn cạnh ảnh 256 px, dùng cùng ngưỡng VRAM và timeout. File RIFE và thư mục model lấy từ nhà phát hành. [RIFE NCNN Vulkan](https://github.com/nihui/rife-ncnn-vulkan)

## Bảo vệ RX 7800 XT

- Chọn **GPU** để dùng DirectML cho upscale. Phân đoạn và tính alpha vẫn chạy trên CPU. **Auto** ưu tiên DirectML khi môi trường hỗ trợ. Mặc định giao diện chọn **CPU**.
- DirectML chạy trong tiến trình riêng, một lượt GPU cùng lúc, một tile mỗi lần. Model nhận vùng 96×96 px, có chồng lấn, nghỉ 50 ms giữa các tile. Nếu bắt đầu khi adapter đang dùng từ **8 GiB**, tool chọn vùng 64×64 px.
- Khi bộ đếm bộ nhớ đồ họa chuyên dụng của Windows chạm **10 GiB** trên bất kỳ adapter nào hoặc mất dữ liệu đo, hoặc khi DirectML lỗi hay hết giờ, tool đóng tiến trình GPU, chạy lại frame đang dở bằng CPU rồi tiếp tục. Timeout DirectML là **25 giây** lúc khởi tạo và **12 giây** mỗi tile. Nếu FP16 của ONNX Runtime CPU gặp lỗi tương thích, tool có thể tải model FP32 đã kiểm checksum để thử lại.
- Nhật ký ghi provider và lý do chuyển sang CPU. Báo cáo ghi mức VRAM cao nhất đã quan sát của adapter trong lượt, gồm cả ứng dụng khác. Ngưỡng này dựa trên mẫu đo trên Windows. Safeguard ở cấp tiến trình nên vẫn phụ thuộc Windows và driver còn phản hồi. [Windows Performance Counters](https://learn.microsoft.com/windows/win32/api/pdh/nf-pdh-pdhgetformattedcounterarrayw)

## Đầu ra

- `master/frames/` chứa PNG RGBA không mất dữ liệu trên toàn canvas đã upscale, với đúng thứ tự frame gốc.
- `runtime/frames/` chứa frame đã crop chung, dạng PNG RGBA hoặc WebP lossless. `atlas/` chứa các trang PNG với đệm trong suốt và RGB được mở rộng quanh mép.
- `animation.json` schema 2 giữ các trường `frameCount`, `width`, `height`, `pivot` và `frames[]`. Đọc `file`, `atlas` và `rect` của từng frame từ metadata. Phiên bản này bổ sung `sourceFrames`, tổng thời lượng, loop, thiết lập nội suy và provider theo frame. Script nhập liệu dùng đường dẫn cố định `frames/` cần chuyển sang đọc `frames[].file`.
- `debug/` có frame nguồn cho preview, alpha mask và các frame cần xem lại. `qa.json` phân biệt `PASS`, `WARNING`, `FAIL`, `MANUAL REVIEW REQUIRED` và `SKIPPED`. `processing_report.json` và `processing.log` lưu thời gian, model/backend và chẩn đoán.
- `preview.html` mở trực tiếp trong trình duyệt. So sánh nguồn và sprite cạnh nhau, phát theo thời lượng, chuyển frame, zoom, đổi nền, xem alpha, hiện pivot và bấm vào sprite để đọc RGBA. Khi có nội suy, có thể chuyển về chỉ xem các frame gốc.

## Chạy từ dòng lệnh

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Process-Assets.ps1 -InputFile "D:\Assets\walk.gif" -Device GPU -Profile Balanced -Interpolation 2 -Target 512x512 -NoOpen
```

Dùng `-InputDir` để quét cả thư mục. Lệnh chỉ có các tham số cũ như `-InputDir`, `-Scale` hoặc `-Magenta` vẫn dùng legacy CPU. Thêm `-AI`, `-Device` hoặc tùy chọn V2 để chạy engine mới. Cache và file xuất nằm trong thư mục tool.

## Model và phạm vi kiểm thử

BiRefNet-lite ONNX dùng giấy phép MIT. Hai model upscale 4× AnimeSharp và UltraSharp công bố theo CC BY-NC-SA 4.0. Đối chiếu giấy phép của model được chọn với mục đích phát hành asset. [BiRefNet-lite](https://huggingface.co/onnx-community/BiRefNet_lite-ONNX) · [AnimeSharp](https://huggingface.co/Kim2091/AnimeSharp) · [UltraSharp](https://huggingface.co/Kim2091/UltraSharp)

Xem [BENCHMARK.md](BENCHMARK.md) để biết các lượt đã chạy, dữ liệu kiểm thử, thời gian, bộ nhớ quan sát và phần chưa xác minh. Windows ML cần Windows và execution provider tương thích. Máy kiểm thử Windows 10 build 19045 dùng DirectML. [Điều kiện Windows ML](https://learn.microsoft.com/en-us/windows/ai/new-windows-ml/get-started)
