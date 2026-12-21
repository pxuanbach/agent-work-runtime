<context>
**Bối cảnh.** Repository này vận hành một runtime quản lý công việc cho agent thông qua CLI nội bộ, kèm tài liệu giao thức và bộ skill quy trình (tạo task, lập kế hoạch, thực thi công việc một lần và công việc hằng ngày). Mọi thay đổi trạng thái và ghi nhận nội dung đều đi qua CLI để đảm bảo kiểm tra điều kiện và tính toàn vẹn dữ liệu.

**Hiện trạng.** Hiện tại, để truyền các đoạn văn bản dài nhiều dòng (bằng chứng hoàn thành, kế hoạch, nội dung quyết định, ghi nhận phát hiện ngoài luồng) vào CLI, người dùng hoặc agent có hai lựa chọn: truyền chuỗi trực tiếp qua tham số dòng lệnh hoặc ghi ra một file tạm rồi truyền đường dẫn file đó vào các flag nhận file.

**Vấn đề cốt lõi.** Cách truyền chuỗi trực tiếp trên Windows dễ lỗi quoting và bị bộ phân tích tham số hiểu nhầm thành flag mới nếu nội dung bắt đầu bằng hai dấu gạch ngang (ví dụ đường kẻ ngang markdown). Trong khi đó, tài liệu và skill hiện ép buộc quy trình tạo file tạm ngoài repo, truyền đường dẫn rồi xóa file, gây thao tác cơ học lặp lại không cần thiết ở bước đưa dữ liệu vào CLI.

**Tại sao cần xử lý.** Sửa điểm nghẽn ở bước nhập liệu giúp loại bỏ vòng lặp tạo-và-xóa file tạm cho mọi lượt chạy, đồng thời xử lý dứt điểm lỗi phân tích tham số inline mà không làm suy yếu bất kỳ cơ chế kiểm tra hay cấu trúc lưu trữ nào của hệ thống. Đây là yêu cầu chỉnh sửa trực tiếp từ người duy trì repo, không cần mở task mới trong quy trình quản lý công việc.
</context>

<task>
Nâng cấp CLI của runtime để hỗ trợ đọc nội dung từ `stdin`, khắc phục lỗi phân tích tham số inline bắt đầu bằng hai dấu gạch ngang, và cập nhật tài liệu giao thức cùng bộ skill quy trình cho phù hợp. Hãy tự khám phá codebase để nắm cấu trúc mã nguồn, tài liệu và bộ kiểm thử hiện có trước khi thực hiện.

Yêu cầu chức năng:
1. **Hỗ trợ đọc từ `stdin` cho mọi flag nhận file:** Khi bất kỳ flag nhận file nội dung nào (kế hoạch, bằng chứng, nội dung quyết định, phát hiện ngoài kế hoạch) nhận giá trị `-`, CLI phải đọc toàn bộ nội dung UTF-8 từ `stdin` thay vì tìm file trên đĩa. Các hành vi kiểm tra đầu vào rỗng, kiểm tra trạng thái/session và cơ chế ghi dữ liệu sau khi đọc giữ nguyên như hiện tại.
2. **Sửa lỗi phân tích tham số inline:** Bộ phân tích tham số dòng lệnh phải nhận đúng giá trị chuỗi cho các flag nhận text ngay cả khi giá trị đó bắt đầu bằng `--` (ví dụ `---`), không được tự động biến giá trị đó thành một flag mới hoặc làm mất giá trị của flag đứng trước.
3. **Cập nhật tài liệu giao thức và bộ skill quy trình:** Cập nhật tài liệu giao thức và các skill quy trình liên quan (bao gồm quy trình hằng ngày, lập kế hoạch, tạo task và thực thi) để ưu tiên hướng dẫn truyền nội dung qua `stdin` (`-`), hoặc dùng file tạm trong thư mục nháp/gitignored làm phương án dự phòng thay vì bắt buộc tạo file tạm ngoài repo. Nếu có bản sao/mirror của các skill trong repo, cần cập nhật đồng bộ.
4. **Bổ sung kiểm thử:** Thêm test tự động cho cả đường đọc từ `stdin` (`-`) lẫn trường hợp giá trị inline bắt đầu bằng `--`.
</task>

<constraints>
- Thực hiện sửa code, tài liệu và test trực tiếp trong repo với tư cách bảo trì hệ thống; không tạo task mới qua quy trình harness cho yêu cầu này.
- Giữ nguyên hoàn toàn cơ chế lưu trữ evidence hiện tại (không tách evidence của one-time task ra file riêng) và không thay đổi các gate kiểm tra trạng thái/session/decision.
- Không sửa, ghi đè, di chuyển hoặc xóa các file đặc tả gốc trong khu vực master prompts của repo.
- Không triển khai các tính năng ngoài phạm vi như evidence manifest hay cơ chế hậu kiểm deliverable mới.
- Giữ nguyên khả năng đọc file từ đường dẫn thông thường của các flag nhận file để không phá vỡ tương thích ngược.
- Với các chi tiết chưa được chỉ định ở đây (như xử lý edge case đầu vào hoặc cấu trúc test), hãy chọn cách phù hợp nhất với codebase và quy ước hiện có.
</constraints>

<acceptance_criteria>
- Các lệnh CLI nhận file nội dung (kế hoạch, bằng chứng, nội dung quyết định, phát hiện ngoài kế hoạch) đọc và xử lý thành công nội dung nhiều dòng khi truyền `-` qua `stdin`, kể cả khi nội dung có ký tự đặc biệt hoặc bắt đầu bằng `--`.
- Các lệnh CLI nhận text trực tiếp xử lý đúng chuỗi giá trị bắt đầu bằng `--` mà không báo lỗi thiếu giá trị hay hiểu nhầm thành flag.
- Tài liệu giao thức và các skill quy trình (kèm bản mirror nếu có) không còn ép buộc tạo file tạm ngoài repo và phản ánh đúng cách dùng `stdin` (`-`).
- Khu vực master prompts gốc và định dạng lưu trữ dữ liệu hiện có không bị thay đổi.
- Toàn bộ bộ kiểm thử hiện có của project cùng các test mới bổ sung đều chạy thành công.
</acceptance_criteria>
