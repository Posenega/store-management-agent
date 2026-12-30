// How Novafield's shop shows a product page, from the founder's
// nova-product-page skill: its stylesheet, its icon drawings, and the fields
// its theme (Porto) and its SEO plugin (Rank Math) read. The stylesheet is
// used exactly as the live pages carry it, so change it here only together
// with the skill.

import type { ShopPage } from "./types";

export const NOVAFIELD_SHOP: ShopPage = {
  layout: {
    prefix: "nfc",
    css: ".nfc{color:#1d2733;font-size:15px;line-height:1.65}.nfc *{box-sizing:border-box}.nfc h2{font-size:24px;line-height:1.3;color:#084a89;margin:0 0 12px;font-weight:700}.nfc h3{font-size:18px;line-height:1.35;color:#084a89;margin:0 0 10px;font-weight:700}.nfc h4{font-size:16px;color:#1d2733;margin:0 0 6px;font-weight:700}.nfc p{margin:0 0 12px;color:#1d2733}.nfc strong{color:#0b2f52}.nfc em{color:#084a89}.nfc-lead{font-size:16.5px;background:#eaf2fa;border-left:4px solid #084a89;border-radius:0 10px 10px 0;padding:16px 18px;margin:0 0 22px}.nfc-lead p:last-child{margin:0}.nfc-nav{display:none;flex-wrap:wrap;gap:6px;margin:0;padding:0}.nfc-nav input{position:absolute;opacity:0;width:1px;height:1px;pointer-events:none}.nfc-nav label{display:inline-flex;align-items:center;gap:8px;margin:0;padding:11px 16px;border-radius:10px 10px 0 0;background:#eaf2fa;color:#084a89;font-weight:600;font-size:14.5px;cursor:pointer;transition:background .15s}.nfc-nav label:hover{background:#d5e5f5}.nfc-nav label svg{width:18px;height:18px;flex:none}.nfc-nav input:focus-visible+label{outline:2px solid #f0a500;outline-offset:2px}.nfc-panel{border:1px solid #d5e2ef;border-top:3px solid #084a89;border-radius:0 10px 10px 10px;padding:24px;background:#fff;margin:0 0 18px}.nfc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(215px,1fr));gap:14px;margin:0 0 24px}.nfc-card{border:1px solid #d5e2ef;border-radius:12px;padding:18px;background:#fff}.nfc-card p{margin:0;font-size:14.5px}.nfc-ic{width:42px;height:42px;border-radius:11px;background:#eaf2fa;color:#084a89;display:flex;align-items:center;justify-content:center;margin:0 0 12px}.nfc-ic svg{width:22px;height:22px}.nfc-two{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px}.nfc-base{border:1px solid #d5e2ef;border-radius:12px;overflow:hidden;background:#fff}.nfc-base-h{background:#084a89;color:#fff;padding:14px 18px;display:flex;align-items:center;gap:10px}.nfc-base-h svg{width:22px;height:22px;flex:none}.nfc .nfc-base-h h3{color:#fff;margin:0}.nfc-base-b{padding:18px}.nfc ul.nfc-check{list-style:none;margin:0 0 4px;padding:0}.nfc ul.nfc-check li{position:relative;padding:0 0 0 30px;margin:0 0 9px;color:#1d2733}.nfc ul.nfc-check li:before{content:'';position:absolute;left:0;top:3px;width:19px;height:19px;border-radius:50%;background:#084a89}.nfc ul.nfc-check li:after{content:'';position:absolute;left:7px;top:6.5px;width:5px;height:9px;border:solid #fff;border-width:0 2px 2px 0;transform:rotate(45deg)}.nfc table.nfc-spec{width:100%;border-collapse:separate;border-spacing:0;border:1px solid #d5e2ef;border-radius:12px;overflow:hidden;margin:0;background:#fff}.nfc table.nfc-spec th,.nfc table.nfc-spec td{padding:12px 16px;text-align:left;border:0;border-bottom:1px solid #e3ecf5;font-size:14.5px;vertical-align:top;color:#1d2733;background:#fff}.nfc table.nfc-spec thead th{background:#084a89;color:#fff;font-weight:700;font-size:14px;letter-spacing:.03em;text-transform:uppercase}.nfc table.nfc-spec tbody th{width:40%;font-weight:700;color:#084a89;background:#f4f8fc}.nfc table.nfc-spec tbody tr:nth-child(even) td{background:#fafcfe}.nfc table.nfc-spec tbody tr:last-child th,.nfc table.nfc-spec tbody tr:last-child td{border-bottom:0}.nfc ol.nfc-steps{list-style:none;counter-reset:s;margin:0 0 22px;padding:0}.nfc ol.nfc-steps li{counter-increment:s;position:relative;padding:4px 0 4px 44px;margin:0 0 10px;min-height:32px;color:#1d2733}.nfc ol.nfc-steps li:before{content:counter(s);position:absolute;left:0;top:0;width:32px;height:32px;border-radius:50%;background:#084a89;color:#fff;font-weight:700;display:flex;align-items:center;justify-content:center;font-size:14px}.nfc-box{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px}.nfc-item{display:flex;gap:12px;align-items:center;border:1px solid #d5e2ef;border-radius:12px;padding:14px;background:#fff}.nfc-qty{flex:none;width:40px;height:40px;border-radius:50%;background:#084a89;color:#fff;font-weight:700;display:flex;align-items:center;justify-content:center}.nfc-warn{background:#fff6e5;border:1px solid #f3d9a4;border-left:4px solid #d98a00;border-radius:0 12px 12px 0;padding:18px}.nfc .nfc-warn h3{color:#8a5600;display:flex;align-items:center;gap:8px}.nfc-warn h3 svg{width:20px;height:20px}.nfc .nfc-warn ul{margin:0;padding-left:20px}.nfc .nfc-warn li{margin:0 0 6px;color:#3d2c0a}.nfc-foot{font-size:13.5px;color:#4a5a6b;margin:18px 0 0;font-style:italic}@media(max-width:600px){.nfc-panel{padding:16px}.nfc-nav label{padding:9px 12px;font-size:13.5px;border-radius:10px}.nfc-nav{margin-bottom:8px}.nfc-panel{border-radius:10px}.nfc table.nfc-spec th,.nfc table.nfc-spec td{padding:10px 12px}}.nfc-two{margin:0 0 26px}.nfc-gap{margin-top:28px}.nfc .nfc-sec{margin-top:4px}/*nfc-site*/#product-tab .resp-tabs-list{border-bottom:1px solid #d5e2ef!important}#product-tab .resp-tabs-list li.resp-tab-item{color:#4a5a6b!important;font-weight:600!important;border-bottom:3px solid transparent!important;padding:10px 0!important;transition:color .15s,border-color .15s}#product-tab .resp-tabs-list li.resp-tab-item:hover{color:#084a89!important;border-bottom-color:#b9d2ea!important}#product-tab .resp-tabs-list li.resp-tab-item.resp-tab-active{color:#084a89!important;border-bottom-color:#084a89!important}#product-tab h2.resp-accordion{color:#1d2733!important;font-weight:600!important;border-color:#d5e2ef!important}#product-tab h2.resp-accordion.resp-tab-active{color:#084a89!important;background:#eaf2fa!important}.woocommerce-product-details__short-description p{color:#1d2733!important;font-size:15.5px!important;line-height:1.65!important;margin:0 0 14px!important}.woocommerce-product-details__short-description strong{color:#0b2f52}.woocommerce-product-details__short-description ul{list-style:none!important;margin:0 0 6px!important;padding:14px 0 0!important;border-top:1px solid #d5e2ef}.woocommerce-product-details__short-description ul li{position:relative;color:#1d2733!important;font-size:15px!important;line-height:1.5!important;padding:0 0 0 28px!important;margin:0 0 9px!important}.woocommerce-product-details__short-description ul li:before{content:'';position:absolute;left:0;top:2px;width:18px;height:18px;border-radius:50%;background:#084a89}.woocommerce-product-details__short-description ul li:after{content:'';position:absolute;left:6.5px;top:5.5px;width:5px;height:9px;border:solid #fff;border-width:0 2px 2px 0;transform:rotate(45deg)}/*/nfc-site*//*nfc-hide*/#tab-title-wcfm_policies_tab,#tab-title-wcfm_enquiry_tab,#tab-wcfm_policies_tab,#tab-wcfm_enquiry_tab,#product-tab h2.resp-accordion:has(+ #tab-wcfm_policies_tab),#product-tab h2.resp-accordion:has(+ #tab-wcfm_enquiry_tab){display:none!important}/*/nfc-hide*/.nfc details{border:1px solid #d5e2ef;border-radius:10px;margin:0 0 8px;background:#fff}.nfc summary{cursor:pointer;padding:13px 16px;font-weight:600;color:#084a89;font-size:15px}.nfc details[open] summary{border-bottom:1px solid #e3ecf5;margin-bottom:12px}.nfc details p{padding:0 16px 14px;margin:0}.nfc-three{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px;margin:0 0 26px}.nfc-note{background:#eaf2fa;border-left:4px solid #084a89;border-radius:0 10px 10px 0;padding:14px 16px;margin:0 0 24px;font-size:14.5px}.nfc-note p{margin:0}.nfc .nfc-warn{margin-bottom:28px}.nfc .nfc-warn:last-child{margin-bottom:0}",
    icons: {
      "butterfly": "M12 6v13M12 8C9 3 3 4 3 9c0 4 4 5 9 3M12 8c3-5 9-4 9 1 0 4-4 5-9 3M12 12c-3 1-6 3-5 6 1 2 4 1 5-2M12 12c3 1 6 3 5 6-1 2-4 1-5-2",
      "layers": "M12 3 3 8l9 5 9-5zM3 12l9 5 9-5M3 16l9 5 9-5",
      "contour": "M4 16c3-4 5-6 8-6s5 2 8 6M4 20h16",
      "moon": "M20 14A8 8 0 1 1 10 4a6.5 6.5 0 0 0 10 10z",
      "wind": "M3 9h11a3 3 0 1 0-3-3M3 14h15a3 3 0 1 1-3 3M3 19h7",
      "drop": "M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z",
      "ruler": "M3 8h18v8H3zM7 8v3M11 8v4M15 8v3",
      "shield": "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
      "person": "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
      "wings": "M3 12c4-6 9-6 9 0 0-6 5-6 9 0-4 5-9 5-9 0 0 5-5 5-9 0z",
      "arrow-to-bar": "M4 12h10M10 8l4 4-4 4M18 5v14",
      "seat": "M4 17h16M6 17v-4a6 6 0 0 1 12 0v4",
      "side-rest": "M4 17h16M7 17c0-5 3-8 8-8M15 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
      "swap": "M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7",
      "warning": "M12 3 2 20h20zM12 10v4M12 17v.5",
      "ring": "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z",
      "bag": "M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2",
      "lumbar": "M9 3c5 5 5 13 0 18M15 4v16",
      "rotate": "M21 12a9 9 0 1 1-3-6.7M21 4v5h-5",
      "height": "M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4",
      "lock": "M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3",
      "feather": "M20 4c-7 0-12 5-12 11v5M8 15h5c4 0 7-5 7-11M4 21l6-6",
      "handle": "M5 8h11a3 3 0 0 1 0 6h-2v7h-3V11H5z",
      "grip": "M4 18h16M6 14h12M8 10h8M10 6h4",
      "star": "M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z",
      "single-tip": "M12 21V9M12 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM9 21h6",
      "quad-base": "M12 3v10M5 20l7-7 7 7M12 13v7M3 20h18",
      "shield-check": "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4",
      "width": "M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4",
      "fold": "M4 6h16M4 18h16M9 10l3 3 3-3M9 14l3-3 3 3",
      "frame": "M6 21V7a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v14M6 12h12",
      "wide-base": "M12 3v12M5 21h14l-3-6H8z",
      "check-circle": "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8.5 12l2.5 2.5 4.5-5",
      "home": "M4 11l8-7 8 7M6 10v10h12V10",
      "box": "M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8",
      "clock": "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
      "heart": "M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z",
      "users": "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20a6 6 0 0 1 12 0M16 5a3 3 0 0 1 0 6M17 14a6 6 0 0 1 4 6",
      "weight": "M9 7a3 3 0 1 1 6 0M6 7h12l2 13H4z",
      "wheel": "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM12 3v7M12 14v7M3 12h7M14 12h7",
      "sparkle": "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16v4M17 18h4",
      "sliders": "M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1M15 5v4M9 10v4M17 15v4",
      "battery": "M4 8h14v8H4zM18 11h2v2h-2M7 11v2M10 11v2",
      "thermometer": "M12 4a2 2 0 0 1 2 2v7.5a4 4 0 1 1-4 0V6a2 2 0 0 1 2-2zM12 10v6",
      "gauge": "M4 16a8 8 0 1 1 16 0M12 16l4-5M4 16h16",
      "brake": "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12h8",
    },
  },
  tabFields: { title: "custom_tab_title", content: "custom_tab_content", priority: "custom_tab_priority" },
  searchFields: { title: "rank_math_title", description: "rank_math_description", keywords: "rank_math_focus_keyword" },
};
