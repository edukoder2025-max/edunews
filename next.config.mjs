/** @type {import('next').NextConfig} */
const nextConfig = {
  async redirects() {
    return [
      { source: '/suscribite', destination: '/apoyar', permanent: true },
      { source: '/nosotros', destination: '/sobre', permanent: true },
      { source: '/como-funciona', destination: '/metodologia', permanent: true },
      { source: '/cookies', destination: '/privacidad', permanent: true },
    ];
  },
};

export default nextConfig;
