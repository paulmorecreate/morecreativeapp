import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    '/api/invoices/[id]/pdf': ['./lib/invoice-template/**'],
  },
};

export default nextConfig;
