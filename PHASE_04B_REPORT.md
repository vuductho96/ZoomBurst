# ZOMBURST · Phase 04B

## Bản chơi

Bản production nằm trong `dist/`. Từ thư mục dự án chạy `npm run preview`. Renderer tiếp tục dùng bảy atlas quái và nền cathedral của Phase 04.

## Những thay đổi đã chơi thử

- Kích thước khung vẽ quái tăng từ 42 lên 50,4 đơn vị (+20%) trước khi nhân hệ số từng loại. Bóng tiếp đất dịch xuống chân. Quái bị thương lùi nhẹ và hiện thanh máu, tank dùng thanh vàng. Game hiện có bốn loại gameplay, Queen và Saint là biến thể hình ảnh.
- Soul Ribbon lấy mẫu trực tiếp từ pointer, gồm cả sự kiện coalesced. Từng nét mới bắt đầu một đường riêng. Đường cong quadratic đi qua các điểm giữa, có lõi ngà, lớp hồng nhạt, đốm vàng, độ rộng theo tốc độ và đuôi tan trong 195 ms. Reduced Effects bỏ dải sáng.
- Hit thường phát flash gọn. Đòn chí mạng thật truyền cờ từ tính sát thương sang VFX. Death phát mảnh theo loại quái, hồn bay và số vàng. Shockwave, độ sáng và số hạt tăng theo quy mô chuỗi. Logic cộng vàng và xóa quái vẫn chạy ngay tại sự kiện death.
- Meteor có lớp lửa trên đường rơi và vùng chạm đất. Thunder nối điểm đánh thật, có nhánh, lõi sáng và vệt điện mặt đất. Freeze có sóng lan, mặt tinh thể và mảnh vỡ. Texture nhỏ dùng lại tranh phép Phase 04, đóng gói cùng bản offline.
- HUD dùng viền vàng cổ, màu burgundy, số ngà và icon phép từ atlas. Combo chuyển sang góc trên phải với chữ serif, các mức Judgment, Mass Purification, Divine Wrath và Apocalypse. Bỏ vòng nổ trang trí giữa sân khi đạt mốc. Bảng thưởng combo và dữ liệu lưu dùng quy tắc hiện hành.
- Giữ ba thẻ Level Up với tranh phép, độ hiếm, cấp và hiệu ứng lấy từ cấu hình gameplay. Tăng độ rõ của trạng thái focus và nhấn. Đã chọn thẻ bằng Enter trong bản production.

## Kiểm tra trên Edge

Hai lượt tự động đi qua Play → Start Run → lên cấp/chọn thẻ → Results. Dùng thao tác chuột và phím kỹ năng. Cả hai đều chạy đủ đồng hồ mô phỏng, không nhảy thời gian đến cuối.

| Lượt | Thời gian trong game | Lượt vuốt | Kills | Level cuối | Infection cuối |
|---|---:|---:|---:|---:|---:|
| 1 | 300 s | 83 | 7.137 | 27 | 11,62% |
| 2 | 300 s | 104 | 7.113 | 27 | 0% |

45/45 unit test và 47/47 Playwright test đã qua trong quá trình kiểm tra. Các kịch bản gồm vuốt nhanh, giữ lên tank, chain, vòng đời Meteor, Thunder qua 20 mục tiêu, Freeze, chọn thẻ, chạm dọc/ngang và lưu tiến trình. Một cảnh riêng đặt 55 quái sát nhau, tắt XP trên mục tiêu thử và dùng Freeze trước khi đánh. Kết quả 55 kills, chuỗi dài nhất 20, Freeze vẫn hoạt động. Sau tinh chỉnh cuối, build production thành công và trình duyệt hoàn thành chọn thẻ bằng bàn phím với 0 page error trong lượt smoke.

## Mật độ và thời gian khung hình

90 khoảng requestAnimationFrame mỗi mức, desktop headless Edge, viewport 1440 × 900. Quần thể stress dùng quái thường. Mốc 1.000 vượt giới hạn 500 của lượt chơi thông thường.

| Quái | FPS đầu | p95 đầu | FPS sau chỉnh | p95 sau chỉnh |
|---:|---:|---:|---:|---:|
| 500 | 59,79 | 16,9 ms | 59,78 | 16,9 ms |
| 1.000 | 50,26 | 33,5 ms | 59,80 | 17,3 ms |

Trên 500 quái, renderer vẽ trực tiếp ô atlas cho quái thường còn đầy máu, chưa đóng băng, bỏ phép xoay và bóng riêng của từng con. Tank và quái cần phản hồi trạng thái vẫn dùng đường vẽ chi tiết. Khi khung hình chậm, renderer hạ số mảnh và bỏ stamp trang trí.

## Ảnh và đối chiếu mockup

- [Soul Ribbon trong bản production](screenshots/phase04b-soul-ribbon.png) — đường vuốt sáng nhất ở đầu và thu nhỏ về đuôi. Nền cathedral vẫn đọc được qua dải sáng.
- [Chuỗi nổ khi đóng băng](screenshots/phase04b-frozen-chain.png) và [Meteor](screenshots/phase02-desktop-meteor.png) — lớp màu và hướng chuyển động phân biệt hai nguyên tố. Nhiều shockwave đồng thời vẫn có thể chồng lên số thưởng.
- [Level Up trong bản production](screenshots/phase04b-level-up.png) — bố cục ba thẻ, đường viền focus, màu hiếm và HUD bên ngoài overlay.
- [Gameplay dọc](screenshots/mobile-gameplay.png) và [Freeze trên mobile](screenshots/phase02-mobile-freeze.png) — kiểm tra bằng touch emulation. Chưa đo FPS trên điện thoại vật lý.

Mockup tập trung nhiều vụ nổ, tia điện và mục tiêu vào cùng một khung. Trong bản chơi mật độ hiệu ứng phụ thuộc vào sự kiện thật, nên đầu lượt chơi thoáng hơn ảnh mẫu. Hai lượt trọn vẹn kiểm tra luồng chơi; số kills không phải benchmark cân bằng. Phép đo stress là một mẫu trên máy phát triển, chưa đo được tình huống vừa đóng băng toàn sân vừa nổ hàng trăm mục tiêu.
