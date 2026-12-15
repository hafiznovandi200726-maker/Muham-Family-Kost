export default {
  serverExternalPackages: ["@libsql/client", "cloudinary"],
  devIndicators: false,
  allowedDevOrigins: [
    "**.run.app",
    "**.aistudio.google.com",
    "**.googleusercontent.com",
    "**.vercel.app",
    "localhost",
    "127.0.0.1",
    "192.168.100.82",
  ],
  experimental: {
    serverActions: {
      bodySizeLimit: "4mb",
      allowedOrigins: [
        "**.run.app",
        "**.aistudio.google.com",
        "**.googleusercontent.com",
        "**.vercel.app",
        "localhost",
        "127.0.0.1",
      ],
    },
  },
};
