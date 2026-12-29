import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = join(__dirname, "..");
const OUTPUT_DIR = join(ROOT_DIR, "supabase", "email-templates");

const BRAND = {
  name: "Đi Đâu Đây",
  senderEmail: "go-and-go@thiennhan.cv",
  domain: "thiennhan.cv",
  tagline: "Mở phòng 24h, chia sẻ khoảnh khắc & trò chuyện cùng bạn bè",
  logoUrl: "https://thiennhan.cv/icons/icon-192.png",
  siteUrlVar: "{{ .SiteURL }}",
};

/** @typedef {"brick" | "green" | "amber"} BadgeTone */

/** @type {Record<BadgeTone, { lightBg: string; lightInk: string; lightBorder: string; darkBg: string; darkInk: string; darkBorder: string }>} */
const BADGE_STYLES = {
  brick: {
    lightBg: "#fceee9",
    lightInk: "#c4492d",
    lightBorder: "#f3cdc0",
    darkBg: "#382019",
    darkInk: "#f07d61",
    darkBorder: "#5c2e23",
  },
  green: {
    lightBg: "#e6f3ec",
    lightInk: "#1e5b3a",
    lightBorder: "#c2e3d0",
    darkBg: "#192e22",
    darkInk: "#63cf90",
    darkBorder: "#2a4f3a",
  },
  amber: {
    lightBg: "#fef5e4",
    lightInk: "#9a5b13",
    lightBorder: "#f6dfaf",
    darkBg: "#332717",
    darkInk: "#eab05c",
    darkBorder: "#543f21",
  },
};

/**
 * Generates shared Light/Dark responsive HTML email markup matching Đi Đâu Đây's design tokens.
 * Supports Apple Mail, Outlook, Thunderbird (`prefers-color-scheme: dark` + `[data-ogsc]/[data-ogsb]`)
 * while preserving readable warm contrast when mobile clients like Gmail apply automatic dark inversion.
 *
 * @param {object} config
 * @param {string} config.subject
 * @param {string} config.preheader
 * @param {string} config.badgeLabel
 * @param {BadgeTone} config.badgeTone
 * @param {string} config.heading
 * @param {string} config.bodyHtml
 * @param {{ label: string; href: string }} [config.cta]
 * @param {{ label: string; tokenVar: string }} [config.otpBox]
 * @param {string} [config.fallbackHref]
 * @param {string} config.footnoteHtml
 */
function renderEmailHtml({
  subject,
  preheader,
  badgeLabel,
  badgeTone,
  heading,
  bodyHtml,
  cta,
  otpBox,
  fallbackHref,
  footnoteHtml,
}) {
  const badge = BADGE_STYLES[badgeTone];

  const ctaHtml = cta
    ? `
                  <tr>
                    <td align="center" style="padding: 24px 0 10px 0; text-align: center;">
                      <table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin: 0 auto;">
                        <tr>
                          <td align="center" bgcolor="#c4492d" class="email-cta-cell" style="border-radius: 12px; background-color: #c4492d; background-image: linear-gradient(#c4492d, #c4492d); text-align: center;">
                            <a href="${cta.href}" target="_blank" rel="noopener noreferrer" class="email-cta-link" style="display: inline-block; padding: 14px 28px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; font-size: 15px; font-weight: 700; line-height: 1.25; color: #ffffff; -webkit-text-fill-color: #ffffff; text-decoration: none; border-radius: 12px; text-align: center;">
                              <span style="color: #ffffff; -webkit-text-fill-color: #ffffff;">${cta.label}</span>
                            </a>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>`
    : "";

  const otpInner = otpBox
    ? `
                  <tr>
                    <td style="padding: ${cta ? "16px" : "22px"} 0 8px 0;">
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="email-subtle" style="background-color: #f3ece0; border: 1px dashed #cfc1ac; border-radius: 14px;">
                        <tr>
                          <td align="center" style="padding: 18px 16px;">
                            <div class="email-muted" style="font-size: 12px; font-weight: 600; color: #867668; margin-bottom: 8px;">
                              ${otpBox.label}
                            </div>
                            <div class="email-code" style="font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', monospace; font-size: 28px; font-weight: 800; letter-spacing: 0.24em; padding-left: 0.24em; color: #2b211a; line-height: 1.2;">
                              ${otpBox.tokenVar}
                            </div>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>`
    : "";

  const otpHtml = otpInner;

  const fallbackHtml = fallbackHref
    ? `
                  <tr>
                    <td style="padding: 16px 0 4px 0;">
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="email-subtle" style="background-color: #f3ece0; border: 1px solid #e5dbcc; border-radius: 12px;">
                        <tr>
                          <td align="left" style="padding: 14px 16px; text-align: left;">
                            <p class="email-muted" style="margin: 0 0 6px 0; font-size: 12px; line-height: 1.5; color: #867668;">
                              Nếu nút bấm không phản hồi, hãy sao chép đường dẫn sau mở bằng trình duyệt:
                            </p>
                            <p style="margin: 0; font-size: 12px; line-height: 1.5; word-break: break-all;">
                              <a href="${fallbackHref}" target="_blank" rel="noopener noreferrer" class="email-link" style="color: #c4492d; text-decoration: underline; word-break: break-all;">${fallbackHref}</a>
                            </p>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>`
    : "";

  return `<!DOCTYPE html>
<html lang="vi" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge" />
  <meta name="x-apple-disable-message-reformatting" />
  <meta name="format-detection" content="telephone=no,address=no,email=no,date=no,url=no" />
  <meta name="color-scheme" content="light dark" />
  <meta name="supported-color-schemes" content="light dark" />
  <title>${subject}</title>
  <style>
    :root {
      color-scheme: light dark;
      supported-color-schemes: light dark;
    }

    body, table, td, a {
      -webkit-text-size-adjust: 100%;
      -ms-text-size-adjust: 100%;
    }

    table, td {
      mso-table-lspace: 0pt;
      mso-table-rspace: 0pt;
    }

    img {
      border: 0;
      outline: none;
      text-decoration: none;
      -ms-interpolation-mode: bicubic;
    }

    @media only screen and (max-width: 600px) {
      .email-wrapper-cell {
        padding: 20px 12px !important;
      }
      .email-card-pad {
        padding: 22px 20px !important;
      }
      .email-heading {
        font-size: 20px !important;
      }
      .email-badge {
        padding: 4px 10px !important;
        font-size: 11px !important;
      }
    }

    @media (prefers-color-scheme: dark) {
      body,
      .email-bg {
        background-color: #171311 !important;
      }
      .email-card {
        background-color: #211b18 !important;
        border-color: #453932 !important;
      }
      .email-subtle {
        background-color: #2c2420 !important;
        border-color: #453932 !important;
      }
      .email-title,
      .email-brand,
      .email-code,
      .email-strong {
        color: #f5efe6 !important;
      }
      .email-text {
        color: #c5b7a8 !important;
      }
      .email-muted {
        color: #96877a !important;
      }
      .email-divider {
        border-top-color: #3a302b !important;
      }
      .email-link {
        color: #ec7458 !important;
      }
      .email-badge {
        background-color: ${badge.darkBg} !important;
        color: ${badge.darkInk} !important;
        border-color: ${badge.darkBorder} !important;
      }
      .email-cta-cell {
        background-color: #c4492d !important;
        background-image: linear-gradient(#c4492d, #c4492d) !important;
      }
      .email-cta-link,
      .email-cta-link span {
        color: #ffffff !important;
        -webkit-text-fill-color: #ffffff !important;
      }
    }
  </style>
  <style>
    [data-ogsb] .email-bg {
      background-color: #171311 !important;
    }
    [data-ogsb] .email-card {
      background-color: #211b18 !important;
      border-color: #453932 !important;
    }
    [data-ogsb] .email-subtle {
      background-color: #2c2420 !important;
      border-color: #453932 !important;
    }
    [data-ogsc] .email-title,
    [data-ogsc] .email-brand,
    [data-ogsc] .email-code,
    [data-ogsc] .email-strong {
      color: #f5efe6 !important;
    }
    [data-ogsc] .email-text {
      color: #c5b7a8 !important;
    }
    [data-ogsc] .email-muted {
      color: #96877a !important;
    }
    [data-ogsc] .email-link {
      color: #ec7458 !important;
    }
    [data-ogsb] .email-badge {
      background-color: ${badge.darkBg} !important;
      border-color: ${badge.darkBorder} !important;
    }
    [data-ogsc] .email-badge {
      color: ${badge.darkInk} !important;
    }
    [data-ogsc] .email-cta-link,
    [data-ogsc] .email-cta-link span {
      color: #ffffff !important;
    }
  </style>
</head>
<body class="email-bg" style="margin: 0; padding: 0; width: 100%; background-color: #faf6ee; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
  <div style="display: none; max-height: 0; overflow: hidden; opacity: 0; color: transparent; mso-hide: all;">
    ${preheader}&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;
  </div>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="email-bg" style="background-color: #faf6ee;">
    <tr>
      <td align="center" class="email-wrapper-cell" style="padding: 32px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width: 540px;">
          <tr>
            <td class="email-card email-card-pad" style="background-color: #fffdf9; border: 1px solid #e5dbcc; border-radius: 18px; padding: 28px 28px 24px 28px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="padding-bottom: 20px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td align="left" valign="middle" style="padding-right: 12px; text-align: left;">
                          <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                            <tr>
                              <td valign="middle" style="padding-right: 10px;">
                                <img src="${BRAND.logoUrl}" width="38" height="38" alt="" style="display: block; width: 38px; height: 38px; border-radius: 10px;" />
                              </td>
                              <td align="left" valign="middle" style="text-align: left;">
                                <div class="email-brand" style="font-size: 15px; font-weight: 700; line-height: 1.2; color: #2b211a;">
                                  ${BRAND.name}
                                </div>
                                <div class="email-muted" style="font-size: 12px; line-height: 1.3; color: #867668; margin-top: 2px;">
                                  ${BRAND.domain}
                                </div>
                              </td>
                            </tr>
                          </table>
                        </td>
                        <td align="right" valign="middle">
                          <span class="email-badge" style="display: inline-block; padding: 5px 11px; border-radius: 999px; border: 1px solid ${badge.lightBorder}; background-color: ${badge.lightBg}; color: ${badge.lightInk}; font-size: 12px; font-weight: 700; line-height: 1.2; white-space: nowrap;">
                            ${badgeLabel}
                          </span>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>

                <tr>
                  <td align="left" style="padding-bottom: 12px; text-align: left;">
                    <h1 class="email-title email-heading" style="margin: 0; font-size: 22px; font-weight: 800; line-height: 1.3; letter-spacing: -0.02em; color: #2b211a; text-align: left;">
                      ${heading}
                    </h1>
                  </td>
                </tr>

                <tr>
                  <td align="left" class="email-text" style="font-size: 15px; line-height: 1.65; color: #625347; text-align: left;">
                    ${bodyHtml}
                  </td>
                </tr>
                ${ctaHtml}
                ${otpHtml}
                ${fallbackHtml}
                <tr>
                  <td style="padding-top: 22px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td align="left" class="email-divider email-muted" style="border-top: 1px solid #e5dbcc; padding-top: 16px; font-size: 13px; line-height: 1.6; color: #867668; text-align: left;">
                          ${footnoteHtml}
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td align="center" style="padding: 18px 12px 0 12px;">
              <p class="email-muted" style="margin: 0; font-size: 12px; line-height: 1.6; color: #867668;">
                ${BRAND.name} · ${BRAND.tagline}
              </p>
              <p style="margin: 4px 0 0 0; font-size: 12px; line-height: 1.6;">
                <a href="https://${BRAND.domain}" target="_blank" rel="noopener noreferrer" class="email-link" style="color: #c4492d; text-decoration: none; font-weight: 600;">${BRAND.domain}</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`;
}

/** @type {Array<{
 *   fileName: string;
 *   group: "Authentication" | "Security";
 *   supabaseLabel: string;
 *   recommendedState: string;
 *   subject: string;
 *   preheader: string;
 *   badgeLabel: string;
 *   badgeTone: BadgeTone;
 *   heading: string;
 *   bodyHtml: string;
 *   cta?: { label: string; href: string };
 *   otpBox?: { label: string; tokenVar: string };
 *   fallbackHref?: string;
 *   footnoteHtml: string;
 * }>} */
const EMAIL_TEMPLATES = [
  {
    fileName: "01-confirm-signup.html",
    group: "Authentication",
    supabaseLabel: "Confirm sign up",
    recommendedState: "Mặc định bật",
    subject: "Xác nhận email để kích hoạt tài khoản — Đi Đâu Đây",
    preheader: "Bấm để xác nhận email và bắt đầu mở phòng chia sẻ khoảnh khắc cùng bạn bè.",
    badgeLabel: "Kích hoạt tài khoản",
    badgeTone: "brick",
    heading: "Chào mừng bạn đến với Đi Đâu Đây",
    bodyHtml: `
      <p style="margin: 0 0 12px 0;">
        Cảm ơn bạn đã đăng ký tài khoản bằng email <strong class="email-strong" style="color: #2b211a;">{{ .Email }}</strong>.
      </p>
      <p style="margin: 0;">
        Chỉ cần một chạm nữa để kích hoạt tài khoản, mở phòng 24 giờ, chia sẻ khoảnh khắc và trò chuyện cùng bạn bè.
      </p>`,
    cta: {
      label: "Xác nhận tài khoản ngay",
      href: `${BRAND.siteUrlVar}/auth/callback?token_hash={{ .TokenHash }}&type=email&next={{ .RedirectTo }}`,
    },
    fallbackHref: `${BRAND.siteUrlVar}/auth/callback?token_hash={{ .TokenHash }}&type=email&next={{ .RedirectTo }}`,
    footnoteHtml:
      "Nếu bạn không thực hiện đăng ký tài khoản tại Đi Đâu Đây, bạn có thể bỏ qua email này một cách an toàn.",
  },
  {
    fileName: "02-invite-user.html",
    group: "Authentication",
    supabaseLabel: "Invite user",
    recommendedState: "Mặc định bật",
    subject: "Bạn nhận được lời mời tham gia Đi Đâu Đây",
    preheader: "Chấp nhận lời mời để tạo tài khoản và tham gia phòng chia sẻ khoảnh khắc trên thiennhan.cv.",
    badgeLabel: "Lời mời tham gia",
    badgeTone: "green",
    heading: "Bạn được mời tham gia Đi Đâu Đây",
    bodyHtml: `
      <p style="margin: 0 0 12px 0;">
        Bạn đã được mời tạo tài khoản trên <strong class="email-strong" style="color: #2b211a;">Đi Đâu Đây</strong> cho địa chỉ <strong class="email-strong" style="color: #2b211a;">{{ .Email }}</strong>.
      </p>
      <p style="margin: 0;">
        Bấm nút bên dưới để xác nhận lời mời và bắt đầu chia sẻ ảnh khoảnh khắc, trò chuyện cùng nhóm của bạn.
      </p>`,
    cta: {
      label: "Chấp nhận lời mời",
      href: `${BRAND.siteUrlVar}/auth/callback?token_hash={{ .TokenHash }}&type=invite&next={{ .RedirectTo }}`,
    },
    fallbackHref: `${BRAND.siteUrlVar}/auth/callback?token_hash={{ .TokenHash }}&type=invite&next={{ .RedirectTo }}`,
    footnoteHtml:
      "Nếu bạn không mong đợi lời mời này hoặc nghĩ rằng có sự nhầm lẫn, cứ bỏ qua email này nhé.",
  },
  {
    fileName: "03-magic-link.html",
    group: "Authentication",
    supabaseLabel: "Magic link or OTP",
    recommendedState: "Mặc định bật",
    subject: "Liên kết đăng nhập một chạm — Đi Đâu Đây",
    preheader: "Dùng liên kết bảo mật một lần này để vào thẳng Đi Đâu Đây không cần mật khẩu.",
    badgeLabel: "Đăng nhập nhanh",
    badgeTone: "brick",
    heading: "Đăng nhập vào Đi Đâu Đây",
    bodyHtml: `
      <p style="margin: 0 0 12px 0;">
        Bạn vừa yêu cầu liên kết đăng nhập nhanh cho tài khoản <strong class="email-strong" style="color: #2b211a;">{{ .Email }}</strong>.
      </p>
      <p style="margin: 0;">
        Bấm nút dưới đây để đăng nhập ngay lập tức. Liên kết chỉ có hiệu lực một lần và sẽ tự động hết hạn để giữ an toàn cho bạn.
      </p>`,
    cta: {
      label: "Đăng nhập ngay",
      href: `${BRAND.siteUrlVar}/auth/callback?token_hash={{ .TokenHash }}&type=email&next={{ .RedirectTo }}`,
    },
    otpBox: {
      label: "Mã xác minh một lần (dự phòng)",
      tokenVar: "{{ .Token }}",
    },
    fallbackHref: `${BRAND.siteUrlVar}/auth/callback?token_hash={{ .TokenHash }}&type=email&next={{ .RedirectTo }}`,
    footnoteHtml:
      "Nếu bạn không gửi yêu cầu đăng nhập này, tài khoản của bạn vẫn an toàn — hãy bỏ qua email này.",
  },
  {
    fileName: "04-change-email.html",
    group: "Authentication",
    supabaseLabel: "Change email address",
    recommendedState: "Mặc định bật",
    subject: "Xác nhận đổi địa chỉ email — Đi Đâu Đây",
    preheader: "Xác nhận yêu cầu cập nhật địa chỉ email cho tài khoản Đi Đâu Đây của bạn.",
    badgeLabel: "Cập nhật email",
    badgeTone: "amber",
    heading: "Xác nhận thay đổi địa chỉ email",
    bodyHtml: `
      <p style="margin: 0 0 12px 0;">
        Yêu cầu thay đổi địa chỉ email từ <strong class="email-strong" style="color: #2b211a;">{{ .Email }}</strong> sang <strong class="email-strong" style="color: #2b211a;">{{ .NewEmail }}</strong> đang chờ bạn xác nhận.
      </p>
      <p style="margin: 0;">
        Bấm nút bên dưới để xác nhận hoàn tất thay đổi này cho tài khoản của bạn.
      </p>`,
    cta: {
      label: "Xác nhận đổi email",
      href: "{{ .ConfirmationURL }}",
    },
    fallbackHref: "{{ .ConfirmationURL }}",
    footnoteHtml:
      "Nếu bạn không thực hiện yêu cầu đổi email, vui lòng bỏ qua thư này và kiểm tra lại mật khẩu tài khoản ngay.",
  },
  {
    fileName: "05-reset-password.html",
    group: "Authentication",
    supabaseLabel: "Reset password",
    recommendedState: "Mặc định bật",
    subject: "Đặt lại mật khẩu tài khoản — Đi Đâu Đây",
    preheader: "Bấm vào liên kết để tạo mật khẩu mới cho tài khoản Đi Đâu Đây của bạn.",
    badgeLabel: "Khôi phục mật khẩu",
    badgeTone: "amber",
    heading: "Tạo mật khẩu mới",
    bodyHtml: `
      <p style="margin: 0 0 12px 0;">
        Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản <strong class="email-strong" style="color: #2b211a;">{{ .Email }}</strong>.
      </p>
      <p style="margin: 0;">
        Bấm nút bên dưới để chuyển tới trang nhập mật khẩu mới. Liên kết chỉ dùng được một lần và hết hạn sau ít phút.
      </p>`,
    cta: {
      label: "Đặt lại mật khẩu",
      href: `${BRAND.siteUrlVar}/auth/callback?token_hash={{ .TokenHash }}&type=recovery&next=%2Flogin%3Fmode%3Dreset`,
    },
    fallbackHref: `${BRAND.siteUrlVar}/auth/callback?token_hash={{ .TokenHash }}&type=recovery&next=%2Flogin%3Fmode%3Dreset`,
    footnoteHtml:
      "Nếu bạn không yêu cầu đặt lại mật khẩu, đừng lo — mật khẩu cũ vẫn được giữ nguyên và bạn chỉ cần bỏ qua email này.",
  },
  {
    fileName: "06-reauthentication.html",
    group: "Authentication",
    supabaseLabel: "Reauthentication",
    recommendedState: "Mặc định bật",
    subject: "Mã xác minh bảo mật — Đi Đâu Đây",
    preheader: "Nhập mã xác minh một lần để tiếp tục thao tác nhạy cảm trên tài khoản.",
    badgeLabel: "Xác minh danh tính",
    badgeTone: "amber",
    heading: "Xác nhận lại danh tính của bạn",
    bodyHtml: `
      <p style="margin: 0 0 12px 0;">
        Trước khi hoàn tất thao tác thay đổi bảo mật trên tài khoản <strong class="email-strong" style="color: #2b211a;">{{ .Email }}</strong>, vui lòng nhập mã xác minh gồm 6 chữ số bên dưới.
      </p>
      <p style="margin: 0;">
        Không chia sẻ mã này cho bất kỳ ai để bảo vệ tài khoản của bạn.
      </p>`,
    otpBox: {
      label: "Mã xác minh một lần của bạn",
      tokenVar: "{{ .Token }}",
    },
    footnoteHtml:
      "Nếu bạn không vừa thực hiện thao tác yêu cầu mã này, hãy đổi mật khẩu tài khoản ngay để đảm bảo an toàn.",
  },
  {
    fileName: "07-security-password-changed.html",
    group: "Security",
    supabaseLabel: "Password changed",
    recommendedState: "Khuyên BẬT",
    subject: "Mật khẩu tài khoản đã được thay đổi — Đi Đâu Đây",
    preheader: "Thông báo bảo mật: mật khẩu tài khoản Đi Đâu Đây của bạn vừa được cập nhật.",
    badgeLabel: "Cảnh báo bảo mật",
    badgeTone: "amber",
    heading: "Mật khẩu của bạn vừa được cập nhật",
    bodyHtml: `
      <p style="margin: 0 0 12px 0;">
        Mật khẩu cho tài khoản <strong class="email-strong" style="color: #2b211a;">{{ .Email }}</strong> trên Đi Đâu Đây vừa được thay đổi thành công.
      </p>
      <p style="margin: 0;">
        Nếu chính bạn vừa thực hiện thao tác này, bạn không cần làm gì thêm. Nếu không phải bạn, hãy vào khôi phục lại mật khẩu ngay lập tức.
      </p>`,
    cta: {
      label: "Kiểm tra & khôi phục tài khoản",
      href: `${BRAND.siteUrlVar}/login`,
    },
    footnoteHtml:
      "Email này được gửi tự động mỗi khi mật khẩu thay đổi để giúp bạn bảo vệ tài khoản kịp thời.",
  },
  {
    fileName: "08-security-email-changed.html",
    group: "Security",
    supabaseLabel: "Email address changed",
    recommendedState: "Khuyên BẬT",
    subject: "Địa chỉ email tài khoản đã thay đổi — Đi Đâu Đây",
    preheader: "Thông báo bảo mật: địa chỉ email đăng nhập Đi Đâu Đây vừa được cập nhật.",
    badgeLabel: "Cảnh báo bảo mật",
    badgeTone: "amber",
    heading: "Địa chỉ email đăng nhập vừa thay đổi",
    bodyHtml: `
      <p style="margin: 0 0 12px 0;">
        Địa chỉ email tài khoản Đi Đâu Đây vừa được cập nhật từ <strong class="email-strong" style="color: #2b211a;">{{ .OldEmail }}</strong> sang <strong class="email-strong" style="color: #2b211a;">{{ .Email }}</strong>.
      </p>
      <p style="margin: 0;">
        Nếu đây là thay đổi do bạn thực hiện, bạn có thể yên tâm bỏ qua email này. Nếu không phải bạn, hãy kiểm tra tài khoản ngay.
      </p>`,
    cta: {
      label: "Mở trang tài khoản",
      href: `${BRAND.siteUrlVar}/login`,
    },
    footnoteHtml:
      "Thư thông báo được gửi nhằm bảo vệ quyền kiểm soát tài khoản của bạn trên thiennhan.cv.",
  },
  {
    fileName: "09-security-phone-changed.html",
    group: "Security",
    supabaseLabel: "Phone number changed",
    recommendedState: "Có thể giữ TẮT (chưa dùng Phone Auth)",
    subject: "Số điện thoại tài khoản đã thay đổi — Đi Đâu Đây",
    preheader: "Thông báo bảo mật: số điện thoại liên kết với tài khoản Đi Đâu Đây vừa thay đổi.",
    badgeLabel: "Cảnh báo bảo mật",
    badgeTone: "amber",
    heading: "Số điện thoại liên kết vừa được cập nhật",
    bodyHtml: `
      <p style="margin: 0 0 12px 0;">
        Số điện thoại gắn với tài khoản <strong class="email-strong" style="color: #2b211a;">{{ .Email }}</strong> trên Đi Đâu Đây vừa được thay đổi.
      </p>
      <p style="margin: 0;">
        Nếu bạn tự cập nhật thông tin này, không cần thao tác thêm. Nếu không phải bạn thực hiện, hãy đăng nhập kiểm tra bảo mật ngay.
      </p>`,
    cta: {
      label: "Kiểm tra tài khoản",
      href: `${BRAND.siteUrlVar}/login`,
    },
    footnoteHtml:
      "Email cảnh báo tự động khi có thay đổi thông tin liên hệ bảo mật.",
  },
  {
    fileName: "10-security-identity-linked.html",
    group: "Security",
    supabaseLabel: "Sign-in method linked",
    recommendedState: "Tùy chọn BẬT/TẮT (nhắc khi liên kết Google)",
    subject: "Đã liên kết phương thức đăng nhập mới — Đi Đâu Đây",
    preheader: "Tài khoản Đi Đâu Đây của bạn vừa liên kết thêm một phương thức đăng nhập mới.",
    badgeLabel: "Bảo mật đăng nhập",
    badgeTone: "green",
    heading: "Đã liên kết phương thức đăng nhập mới",
    bodyHtml: `
      <p style="margin: 0 0 12px 0;">
        Tài khoản <strong class="email-strong" style="color: #2b211a;">{{ .Email }}</strong> vừa được liên kết thêm phương thức đăng nhập qua <strong class="email-strong" style="color: #2b211a;">{{ .Provider }}</strong>.
      </p>
      <p style="margin: 0;">
        Nếu đây là thao tác của bạn, bạn có thể đăng nhập bằng phương thức vừa liên kết ngay từ bây giờ.
      </p>`,
    cta: {
      label: "Quản lý tài khoản",
      href: `${BRAND.siteUrlVar}/my-rooms`,
    },
    footnoteHtml:
      "Nếu bạn không thực hiện liên kết này, hãy đổi mật khẩu ngay để khóa quyền truy cập lạ.",
  },
  {
    fileName: "11-security-identity-unlinked.html",
    group: "Security",
    supabaseLabel: "Sign-in method removed",
    recommendedState: "Tùy chọn BẬT/TẮT",
    subject: "Đã gỡ một phương thức đăng nhập — Đi Đâu Đây",
    preheader: "Thông báo bảo mật: một phương thức đăng nhập đã được gỡ khỏi tài khoản Đi Đâu Đây.",
    badgeLabel: "Cảnh báo bảo mật",
    badgeTone: "amber",
    heading: "Đã gỡ phương thức đăng nhập",
    bodyHtml: `
      <p style="margin: 0 0 12px 0;">
        Phương thức đăng nhập <strong class="email-strong" style="color: #2b211a;">{{ .Provider }}</strong> vừa được gỡ khỏi tài khoản <strong class="email-strong" style="color: #2b211a;">{{ .Email }}</strong>.
      </p>
      <p style="margin: 0;">
        Nếu không phải bạn vừa thao tác, hãy đăng nhập ngay và đổi mật khẩu để bảo vệ tài khoản.
      </p>`,
    cta: {
      label: "Kiểm tra bảo mật",
      href: `${BRAND.siteUrlVar}/login`,
    },
    footnoteHtml:
      "Thông báo tự động giúp bạn theo dõi mọi thay đổi về cách đăng nhập vào tài khoản.",
  },
  {
    fileName: "12-security-mfa-added.html",
    group: "Security",
    supabaseLabel: "MFA method added",
    recommendedState: "Có thể giữ TẮT (chưa dùng MFA)",
    subject: "Đã bật thêm xác thực 2 bước (MFA) — Đi Đâu Đây",
    preheader: "Tài khoản Đi Đâu Đây của bạn vừa kích hoạt phương thức xác thực nhiều lớp.",
    badgeLabel: "Bảo mật MFA",
    badgeTone: "green",
    heading: "Đã thêm phương thức xác thực bảo mật",
    bodyHtml: `
      <p style="margin: 0 0 12px 0;">
        Phương thức xác thực bảo mật (MFA) <strong class="email-strong" style="color: #2b211a;">{{ .FactorType }}</strong> vừa được thêm cho tài khoản <strong class="email-strong" style="color: #2b211a;">{{ .Email }}</strong>.
      </p>
      <p style="margin: 0;">
        Nếu bạn tự kích hoạt tính năng này, tài khoản của bạn nay đã an toàn hơn. Nếu không phải bạn, hãy kiểm tra ngay.
      </p>`,
    cta: {
      label: "Kiểm tra tài khoản",
      href: `${BRAND.siteUrlVar}/login`,
    },
    footnoteHtml:
      "Thông báo tự động khi có phương thức xác thực 2 bước mới được đăng ký.",
  },
  {
    fileName: "13-security-mfa-removed.html",
    group: "Security",
    supabaseLabel: "MFA method removed",
    recommendedState: "Có thể giữ TẮT (chưa dùng MFA)",
    subject: "Đã gỡ phương thức xác thực 2 bước (MFA) — Đi Đâu Đây",
    preheader: "Cảnh báo bảo mật: phương thức xác thực 2 bước vừa bị gỡ khỏi tài khoản.",
    badgeLabel: "Cảnh báo MFA",
    badgeTone: "amber",
    heading: "Phương thức xác thực bảo mật đã bị gỡ",
    bodyHtml: `
      <p style="margin: 0 0 12px 0;">
        Phương thức xác thực bảo mật (MFA) <strong class="email-strong" style="color: #2b211a;">{{ .FactorType }}</strong> vừa bị gỡ khỏi tài khoản <strong class="email-strong" style="color: #2b211a;">{{ .Email }}</strong>.
      </p>
      <p style="margin: 0;">
        Nếu không phải bạn tự tắt tính năng này, hãy đổi mật khẩu và kiểm tra tài khoản ngay lập tức.
      </p>`,
    cta: {
      label: "Kiểm tra tài khoản ngay",
      href: `${BRAND.siteUrlVar}/login`,
    },
    footnoteHtml:
      "Email được gửi tự động để cảnh báo thay đổi cài đặt xác thực hai lớp.",
  },
];

function buildReadme() {
  const authRows = EMAIL_TEMPLATES.filter((item) => item.group === "Authentication")
    .map(
      (item) =>
        `| **${item.supabaseLabel}** | ${item.recommendedState} | \`${item.subject}\` | \`${item.fileName}\` |`,
    )
    .join("\n");

  const securityRows = EMAIL_TEMPLATES.filter((item) => item.group === "Security")
    .map(
      (item) =>
        `| **${item.supabaseLabel}** | ${item.recommendedState} | \`${item.subject}\` | \`${item.fileName}\` |`,
    )
    .join("\n");

  return `# Bộ Email Templates Sáng / Tối — Đi Đâu Đây

Toàn bộ file HTML trong thư mục này được sinh từ 1 nguồn chung tại [scripts/build-email-templates.mjs](../../scripts/build-email-templates.mjs) để giữ đồng bộ màu sắc, typography và chế độ **Light / Dark Mode** của \`thiennhan.cv\`.

Nếu cần chỉnh sửa câu chữ hay màu sắc, hãy sửa trong [scripts/build-email-templates.mjs](../../scripts/build-email-templates.mjs) rồi chạy lại:

\`\`\`bash
node scripts/build-email-templates.mjs
\`\`\`

---

## Bảng đối chiếu copy-paste vào Supabase Dashboard (\`Authentication → Emails → Templates\`)

> **Checklist đồng bộ cấu hình trước khi test:**
> - **Brevo (\`Senders, domains, IPs\` → \`Senders\`) & Supabase (\`Emails\` → \`SMTP Settings\`):** dùng người gửi \`${BRAND.name} <${BRAND.senderEmail}>\`.
> - **Supabase (\`Authentication\` → \`URL Configuration\`):** đảm bảo **Site URL** là \`https://${BRAND.domain}\` (**không** có dấu \`/\` ở cuối) và **Redirect URLs** đã có \`https://${BRAND.domain}/**\`.
> - **Cloudflare Worker:** Nhớ push git / deploy lại app sau khi cập nhật \`src/app/auth/callback/route.ts\`.

### 1. Nhóm \`Authentication\` (6 mẫu — dán đủ cả 6)

| Mục trên Supabase | Trạng thái | Subject (copy vào ô Subject) | File HTML (copy toàn bộ dán vào Body → Source) |
|---|---|---|---|
${authRows}

### 2. Nhóm \`Security\` (7 mẫu — khuyên bật \`Password changed\` & \`Email address changed\`)

| Mục trên Supabase | Khuyên dùng | Subject (copy vào ô Subject) | File HTML (copy toàn bộ dán vào Body → Source) |
|---|---|---|---|
${securityRows}
`;
}

mkdirSync(OUTPUT_DIR, { recursive: true });

for (const template of EMAIL_TEMPLATES) {
  const html = renderEmailHtml(template);
  writeFileSync(join(OUTPUT_DIR, template.fileName), html, "utf8");
}

writeFileSync(join(OUTPUT_DIR, "README.md"), buildReadme(), "utf8");

console.log(`Generated ${EMAIL_TEMPLATES.length} email templates + README.md in ${OUTPUT_DIR}`);
