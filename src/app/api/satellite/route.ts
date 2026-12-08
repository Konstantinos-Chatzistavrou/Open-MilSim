import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';

/**
 * CORS-safe Next.js proxy for EOX Sentinel-2 Cloudless satellite imagery (CC-BY 4.0).
 * Free & legal for open-source and free games with attribution:
 *   "Sentinel-2 cloudless by EOX IT Services GmbH (Contains modified Copernicus Sentinel data)"
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const { searchParams } = new URL(req.url);
  const z = parseInt(searchParams.get('z') ?? '14', 10);
  const x = parseInt(searchParams.get('x') ?? '0', 10);
  const y = parseInt(searchParams.get('y') ?? '0', 10);

  if (!Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y) || z < 1 || z > 15) {
    return NextResponse.json({ error: 'Invalid slippy tile parameters' }, { status: 400 });
  }

  const upstream = `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2021_3857/default/g/${z}/${y}/${x}.jpg`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(upstream, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Open-MilSim/1.0 (https://github.com/Konstantinos-Chatzistavrou/Open-MilSim)',
      },
    });
    clearTimeout(timer);

    if (!res.ok) {
      return NextResponse.json({ error: `Upstream returned ${res.status}` }, { status: 502 });
    }

    const bytes = await res.arrayBuffer();
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        'Content-Type': 'image/jpeg',
        'Cache-Control': 'public, max-age=86400, immutable',
        'X-Attribution': 'Sentinel-2 cloudless by EOX IT Services GmbH (CC-BY 4.0)',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Satellite tile temporarily unavailable' }, { status: 504 });
  }
}
