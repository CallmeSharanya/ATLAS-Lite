import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Dev only: let a phone on the same Wi-Fi (or an https tunnel) load the dev
  // server's scripts. Has no effect on a production build.
  allowedDevOrigins: ["192.168.*.*", "*.trycloudflare.com"],
  images: {
    // Large photo backgrounds: allow sharper resized copies than the default 75.
    qualities: [75, 85, 90],
    // Phones with 3x screens need wide copies of full-screen photos.
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048, 2560],
  },
};

export default nextConfig;
