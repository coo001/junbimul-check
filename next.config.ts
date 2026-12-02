import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  outputFileTracingIncludes: {
    "/api/analyze": ["./fixtures/notices/01.png", "./fixtures/recorded/*.json"],
    "/api/sample-image": ["./fixtures/notices/01.png"],
  },
};
export default config;
