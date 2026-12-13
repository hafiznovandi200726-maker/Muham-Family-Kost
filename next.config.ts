export default {
  serverExternalPackages: ["@libsql/client", "cloudinary"],
  devIndicators: false,
  allowedDevOrigins: ["192.168.100.82"],
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
};
