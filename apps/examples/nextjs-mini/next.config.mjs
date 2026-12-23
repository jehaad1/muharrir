/** @type {import('next').NextConfig} */
const nextConfig = {
  // The workspace packages ship ESM; let Next compile them with the app.
  transpilePackages: ["@muharrir/core", "@muharrir/react", "@muharrir/styles"],
};
export default nextConfig;
