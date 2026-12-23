/** @type {import('next').NextConfig} */
const nextConfig = {
  async redirects() {
    return [
      { source: '/noticias/:path*', destination: '/informes', permanent: true },
      { source: '/news/:path*', destination: '/informes', permanent: true },
      { source: '/categoria/:path*', destination: '/informes', permanent: true },
      { source: '/category/:path*', destination: '/informes', permanent: true },
      { source: '/suscribite', destination: '/apoyar', permanent: true },
      { source: '/nosotros', destination: '/sobre', permanent: true },
      { source: '/como-funciona', destination: '/metodologia', permanent: true },
      { source: '/cookies', destination: '/privacidad', permanent: true },
      { source: '/search', destination: '/informes', permanent: true },
    ];
  },
};

export default nextConfig;
