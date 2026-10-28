export default function Home() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center p-6">
      <h1 className="text-4xl font-bold mb-4">Atlas Lite</h1>
      <p className="text-lg text-gray-600 mb-8 text-center">
        Explore 3D heritage scenes on your phone
      </p>
      <button className="bg-blue-600 text-white text-lg font-semibold px-8 py-4 rounded-xl shadow-lg active:scale-95 transition-transform">
        Find or scan this place
      </button>
    </main>
  );
}

