# Phase 04C · Cathedral Spawn Director

## Bản chơi và trình chỉnh map

Chạy `npm run build` rồi `npm run preview` để mở bản production. Để chỉnh map, chạy `npm run dev`, mở `/?mapEditor`, bấm **Play → Start Run**. Editor chỉ có trong dev build. Đóng bảng điều khiển bằng tiêu đề hoặc tắt lớp phủ bằng **Overlay** để điều khiển lại đấu trường.

Chọn loại vùng, nhấp từng đỉnh rồi chọn **Finish polygon**. **Move vertex** kéo một đỉnh; **Inspect** chọn vùng; **Delete** xóa vùng đã chọn. **Preferred point** thêm ứng viên spawn. **Margin**, **Grid**, **Undo**, **Redo**, **Simulate** và bộ chọn quái dùng chung cấu hình đang chạy. **Save JSON / Load JSON** lưu và nạp map trong phiên thử. Để dùng lâu dài, thay cấu hình ở `src/spawn/cathedral.json` bằng bản đã kiểm tra.

## Mặt bằng và tọa độ

Mặt bằng gốc 2172 × 724. Tọa độ polygon nằm trong khoảng 0–1 của cả tranh. Phép chiếu sang world dùng cùng chiều rộng tranh và phần cắt hai bên như canvas; DPR chỉ ảnh hưởng độ phân giải vẽ. Phần sàn quanh con dấu giữa nhà thờ đi được. Biên trong của tường, chân trụ nến hai bên, hai tháp góc dưới và các trụ nhô lên từ hàng rào dưới được loại khỏi vùng hoạt động. Các vùng boss nằm sâu trong phần sàn rộng.

Bản đồ có cache khoảng cách tới vật cản trên lưới 24 đơn vị. Ô gần biên dùng kiểm tra polygon chính xác. Quái đi bộ thử trượt theo trục khi gặp vật cản và đổi đích khi bị chặn. Quái bay chỉ vượt được obstacle có cờ `low`; cathedral hiện không đánh dấu chân trụ nào là thấp.

## Ngân sách và kích hoạt

Spawn Director tích lũy ngân sách từ hàm tốc độ và hệ số độ khó hiện có, gộp thành nhóm rồi chọn điểm theo mật độ lân cận, vị trí vừa dùng và khoảng cách tới swipe. Phân bố theo ô sàn tạo ưu tiên tự nhiên cho vùng chứa được nhiều vị trí hợp lệ. Mỗi nhóm đặt trước đĩa bao cổng và đội hình; mỗi thành viên được kiểm tra lại lúc kích hoạt. Quái đang xuất hiện chỉ là ảnh vẽ, chưa tham gia spatial hash, sát thương, corruption hay phần thưởng.

Bảy profile dùng bốn bộ chỉ số chiến đấu hiện có. Fallen Saint và Mourning Queen dùng quy tắc di chuyển bay; Queen dùng vùng và kích thước cổng boss riêng. Phase này không thêm thanh máu hay AI chiến đấu mới. Nhóm có 1–8 thành viên tùy profile; khi thiếu chỗ, phần chưa đặt được ở lại trong ngân sách. Giới hạn 500 tính cả phần đã đặt trước. Có tối đa 24 cổng cùng lúc và tối đa 20 ứng viên mỗi lần tìm cho một kích thước nhóm. Phần tử cổng được tái sử dụng.

Cổng đi qua Requested, Validating, Reserved, Opening, Summoning, Closing và Completed. Ở tốc độ chuẩn: mở 420 ms, giữ 80 ms, giãn cách thành viên 80 ms, chuyển từ ảnh xuất hiện sang quái thật sau 160 ms, đóng 320 ms. Nhịp trình diễn tăng khi tốc độ yêu cầu vượt 45 quái/giây. Pause hủy các reservation cũ, giữ ngân sách để lập lịch lại khi resume. Restart và kết thúc lượt thu hồi trạng thái cổng.

## Asset

Đã đọc hai bản `animation.json` tại `output/Portal-verified/20261203_153551_e04817`. Mỗi clip có 30 khung, mỗi khung 100 ms. Open và Close có crop và pivot riêng; mỗi khung được đặt lại vào canvas nguồn 640 × 360 trước khi đóng thành atlas 192 × 108 mỗi ô. Renderer dùng chung điểm neo mặt sàn và chọn frame từ bảng thời lượng. Khi chưa có idle, giữ nguyên frame Open cuối.

Quan sát cho thấy vòng Open cuối rộng hơn vòng Close đầu và các gai ở viền khác nhau. Bản chơi trộn hai frame trong một phần tư đầu pha đóng (80 ms ở tốc độ chuẩn). Hai atlas tải thành công trong bản production và trang chạy không phát sinh page error trong lượt smoke.

## Bằng chứng

- [Ảnh từ bản production](screenshots/phase04c-production.png)
- [Nhiều cổng đang mở](screenshots/phase04c-portals.png)
- [Polygon, footprint, điểm ứng viên và reservation trong editor](screenshots/phase04c-map.png)

Đã kiểm tra ảnh thường và ảnh overlay trên chính nền cathedral. Cổng trong ảnh nằm trên mặt sàn, vùng boss bao phần giữa, biên cấm bám hàng tường và chân trụ. Đây là kiểm tra trực quan bổ sung cho phép thử hình học.

## Giới hạn

Các số đo trình duyệt dùng Edge desktop; test touch dùng giả lập. Chưa đo FPS trên điện thoại Android vật lý. Vùng vật cản là các polygon biên soạn thủ công trên một tranh tĩnh; khi đổi artwork cần cập nhật JSON. Cổng bị khuất hoặc không đủ chỗ sau đổi tỷ lệ màn hình có thể phải đặt lại ở vùng khác.

## Kết quả đo

- 12.000 lần thử từ bộ sinh số có seed tại ba kích thước world (900 × 520, 640 × 1100, 1190 × 480). Có **6.204** vị trí/đội hình được chấp nhận. Bộ kiểm tra riêng dùng winding number, lấy mẫu 16 điểm trên chu vi từng footprint và đối chiếu các vùng. Không ghi nhận vi phạm trong mẫu. Lần chạy unit cuối đo trung bình **6,0 µs** cho một lần gọi validator, gồm cả trường hợp từ chối sớm.
- Trong 30 giây mô phỏng có **96** đơn vị ngân sách, gồm 30 ban đầu. Cuối mẫu có 89 quái hoạt động, trong đó một runner được test thêm riêng để kiểm tra va chạm, và 8 đang chờ. Tổng của director là 88 + 8 = 96. Runner đi gần vật cản nội bộ do test chèn thêm vẫn giữ đủ clearance suốt 1.800 bước.
- Đã kiểm tra reservation không chồng nhau, chưa cộng thưởng khi đang emerge, không trả thưởng hai lần, pending được dọn khi pause và anchor hợp lệ giữ nguyên tọa độ trên tranh sau resize.
- **49/49 unit test** và **49/49 Playwright test** đã qua trong quá trình QA. Build production thành công.

Mỗi mức dưới đây lấy 90 khoảng requestAnimationFrame trong game thật. Ở mức giữa, một quái mới được kích hoạt trong thời gian lấy mẫu.

| Số quái đầu → cuối | Trung bình | p95 |
|---|---:|---:|
| 100 → 100 | 17,28 ms | 16,9 ms |
| 250 → 251 | 16,72 ms | 16,9 ms |
| 500 → 500 | 16,73 ms | 17,0 ms |
