CUSTOM NLG | Free Fire Esports

Tệp trong gói:
- index.html: Trang chính, lịch thi đấu, đăng ký, thanh chữ chạy, menu, footer và nút CSKH.
- admin.html: Trang quản trị đăng nhập, logo thương hiệu, quản lý giải/đội đăng ký, danh sách đội thi đấu, liên kết footer và thông tin CSKH.
- contact.html: Trang liên hệ riêng cho Facebook, Messenger, Zalo và số điện thoại.
- tinhdiem.html: Trang tính điểm Free Fire riêng, mở từ menu 3 gạch trên trang chủ.

Cách mở trong Acode:
1. Giải nén toàn bộ ZIP vào cùng một thư mục.
2. Mở index.html để xem trang chính.
3. Mở admin.html để quản trị. Tài khoản demo mặc định: admin / NLGadmin123!
4. Đăng nhập Admin, chỉnh các mục rồi nhấn nút Lưu tương ứng.

Lưu ý quan trọng:
- Đây là bản demo HTML dùng localStorage. Dữ liệu chỉ lưu trong trình duyệt/nguồn gốc đang chạy và không tự đồng bộ sang thiết bị khác.
- Để trang chính, Admin và contact.html đọc chung dữ liệu, nên chạy các tệp cùng một website/địa chỉ (ví dụ cùng thư mục trên cùng hosting hoặc cùng preview server trong Acode), không mở từng tệp ở các môi trường có origin khác nhau.
- Thông tin đăng nhập demo ở phía trình duyệt không thay thế hệ thống xác thực máy chủ cho website công khai.


Cập nhật v12:
- Menu 3 gạch có thêm mục “Tính điểm Free Fire”, liên kết đến phần tính điểm trên trang chủ.
- Giao diện phần tính điểm đã đồng bộ màu xanh-trắng CUSTOM NLG.
- Chức năng hiện tại mới kiểm tra ID trong danh sách đăng ký lưu trên trình duyệt; CHƯA kết nối API Garena và chưa tạo điểm chính thức. Muốn tính điểm thật cần triển khai backend an toàn trên máy chủ và xác minh API Garena còn cho phép truy cập.
- Không đưa cookie phiên Garena vào HTML/JavaScript công khai.

Cập nhật v14:
- Tách trang Tính điểm Free Fire thành tinhdiem.html riêng, không còn hiển thị trong trang chủ.
- Menu 3 gạch trên index.html dẫn đến trang tinhdiem.html.
- Trang tính điểm có nút quay lại trang chủ và giữ giao diện xanh-trắng.
- Chức năng gửi yêu cầu hiện là giao diện minh họa; chưa kết nối backend/API Garena thật.
