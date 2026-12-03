# Tách nền, làm nét, upscale asset GIF

Bấm đúp **Run-Assets.bat**. Công cụ xử lý mọi GIF trong thư mục `asset gif` và các thư mục con. Kết quả nằm trong `output/<lần chạy>/`, giữ cấu trúc thư mục. Mỗi GIF cho ra PNG nền trong suốt theo từng frame, `animation.json` chứa thời lượng frame, kích thước và pivot, cùng `preview.html` để xem chuyển động.

Mặc định công cụ tự dò màu nền và upscale 2×. Dùng `-Magenta` cho asset nền hồng magenta. Giảm `-Tolerance` nếu ăn vào nhân vật, tăng nếu còn nền. Công cụ phù hợp nhất với nền tương đối đồng nhất.

```bat
Run-Assets.bat -InputDir "D:\Asset Moi" -Scale 3 -Tolerance 35 -Sharpen 60
Run-Assets.bat -Magenta -NoOpen
```

Giữ `Untitled1.ps1` cùng thư mục. Bộ chạy sử dụng Windows PowerShell và System.Drawing có sẵn trên Windows.
