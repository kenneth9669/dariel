import { ImageResponse } from "next/og";

export const size = {
  width: 192,
  height: 192,
};

export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#0f172a",
          borderRadius: "40px",
          color: "#10b981",
          fontSize: 76,
          fontWeight: 800,
          letterSpacing: "-0.04em",
        }}
      >
        VS
      </div>
    ),
    {
      ...size,
    }
  );
}
