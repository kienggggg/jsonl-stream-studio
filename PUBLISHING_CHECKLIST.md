# Checklist Thao Tác Vật Lý & Danh Tính Để Phát Hành ($0 / 0 VND)

Toàn bộ mã nguồn, bộ kiểm thử, trang landing page và tài liệu đã được dựng sẵn tại `d:\jsonl-stream-studio`.
Bạn chỉ cần thực hiện 4 bước sau (không tốn đồng nào) để sản phẩm lên chợ và bắt đầu nhận tiền về ngân hàng Việt Nam:

---

## Bước 1: Tạo Repo GitHub & Bật GitHub Pages ($0)
1. Tạo 1 repository public trên GitHub tên `jsonl-stream-studio`.
2. Push toàn bộ thư mục `d:\jsonl-stream-studio` lên GitHub.
3. Vào **Settings -> Pages**:
   - Source: **Deploy from a branch**
   - Branch: `main`, Folder: `/docs`
   - Lưu lại để lấy URL công khai: `https://<TEN_GITHUB_CUA_BAN>.github.io/jsonl-stream-studio/`
4. Kiểm tra trang mở được `200 OK` (gồm cả `privacy.html`).

---

## Bước 2: Mở tài khoản Polar.sh & KYC cá nhân Việt Nam ($0)
1. Đăng ký tài khoản tại [polar.sh](https://polar.sh) (chọn gói **Starter — $0/tháng**).
2. Tạo **Organization** mới, khai báo Website là link GitHub Pages ở Bước 1.
3. Vào **Finance -> Payout Account** để hoàn tất KYC cá nhân (CCCD/Hộ chiếu + tài khoản ngân hàng Việt Nam qua Stripe Connect Express).
4. Tạo 2 sản phẩm Digital Product kèm **Benefit loại License Key** (cho phép tối đa 3 activations/key):
   - **Pro Monthly:** `$5 / month` (Recurring)
   - **Pro Lifetime:** `$15` (One-time)
5. Lấy **Organization ID (UUID)** và 2 **Checkout URL** từ Polar dashboard.

---

## Bước 3: Cập nhật ID thật vào 3 file cấu hình
Mở và thay thế các dòng `REPLACE_WITH_...`:
1. `src/config/polarConfig.js`:
   - `ORGANIZATION_ID` -> Organization UUID của Polar
   - `CHECKOUT_MONTHLY_URL` / `CHECKOUT_LIFETIME_URL` -> Link checkout Polar
   - `DOCS_URL` / `PRIVACY_URL` -> Link GitHub Pages của bạn
2. `docs/index.html`: thay 2 link `https://polar.sh/REPLACE_WITH_YOUR_ORG` và link Marketplace sau khi publish.
3. `package.json`: thay `publisher` (`jsonl-stream-studio` nếu còn trống hoặc ID bạn tạo), `repository`, `homepage`, `bugs` bằng ID thật của bạn.

---

## Bước 4: Publish lên Open VSX Registry ($0 — Không cần thẻ ngân hàng)
> **Lưu ý:** Microsoft VS Code Marketplace hiện bắt xác minh Azure bằng thẻ Visa/Mastercard vật lý (tạm giữ ~$1). Để giữ đúng ngân sách **0$ / 0 VNĐ và không cần thẻ**, ta phát hành chính qua **Open VSX** (chợ extension mặc định của Cursor, Windsurf, VSCodium, Trae — đúng tệp kỹ sư AI hay dùng file `.jsonl` nhất).

1. Tạo tài khoản miễn phí tại [accounts.eclipse.org](https://accounts.eclipse.org) — **điền đúng GitHub Username** của bạn vào hồ sơ Eclipse.
2. Đăng nhập [open-vsx.org](https://open-vsx.org) bằng tài khoản GitHub -> vào **Settings / Profile** -> bấm **Log in with Eclipse** -> bấm **Show Publisher Agreement** và xác nhận đồng ý.
3. Trong phần **Access Tokens** trên `open-vsx.org`, tạo một token mới.
4. Mở terminal tại `d:\jsonl-stream-studio` và chạy đúng 2 lệnh sau với file `.vsix` đã đóng gói sẵn:
   ```powershell
   npx ovsx create-namespace jsonl-stream-studio -p <OPEN_VSX_TOKEN>
   npx ovsx publish jsonl-stream-studio-0.1.0.vsix -p <OPEN_VSX_TOKEN>
   ```
5. *(Tùy chọn)* Upload thêm file `jsonl-stream-studio-0.1.0.vsix` lên **GitHub Releases** của repo để người dùng VS Code gốc cài trực tiếp bằng 1 click (`Install from VSIX...`).

---

## Mẹo tăng tỷ lệ chuyển đổi (Không cần chạy quảng cáo)
- Chụp 2–3 ảnh màn hình extension đang mở một file `.jsonl` lớn + bảng Eval Diff, chèn vào `README.md` trước khi chạy `vsce publish` để trang VS Code Marketplace trông chuyên nghiệp hơn.
- Khi có 5 USD lợi nhuận đầu tiên trên Polar, có thể đóng gói thêm bản Browser Extension nếu muốn mở rộng sang Chrome Web Store.
