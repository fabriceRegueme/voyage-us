import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  basePath: "/voyage-us",
  images: { unoptimized: true },
};

export default nextConfig;