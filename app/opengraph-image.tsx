import { ImageResponse } from "next/og";

export const alt = "RegPilot: ask IFSCA regulations and get the clause that proves it";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Link-preview image shown when the RegPilot URL is shared. */
export default function OpengraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: 72,
        background: "#16234a",
        color: "white",
        fontFamily: "serif",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
        <div
          style={{
            width: 64,
            height: 64,
            borderRadius: 16,
            background: "#e0ac4a",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <svg width="36" height="36" viewBox="0 0 24 24">
            <path
              d="M5 12.5 10 17.5 19 7.5"
              fill="none"
              stroke="#16234a"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <div style={{ fontSize: 44, fontWeight: 700 }}>RegPilot</div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div style={{ fontSize: 68, fontWeight: 700, lineHeight: 1.1 }}>Ask the regulations.</div>
        <div style={{ fontSize: 68, fontWeight: 700, lineHeight: 1.1, color: "#e0ac4a" }}>
          Get the clause that proves it.
        </div>
      </div>
      <div style={{ fontSize: 28, color: "rgba(255,255,255,0.75)" }}>
        AI compliance copilot for GIFT IFSC · every citation verified against IFSCA text
      </div>
    </div>,
    size,
  );
}
