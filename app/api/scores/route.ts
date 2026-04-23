import { NextResponse } from 'next/server';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const gasUrl = process.env.NEXT_PUBLIC_GAS_URL;
  const action = searchParams.get('action');

  if (!gasUrl) {
    console.error("GAS_URL is missing in environment variables!");
    return NextResponse.json([], { status: 500 });
  }

  try {
    // 서버 사이드에서 구글 시트에 요청 (캐시 무효화 포함)
    const response = await fetch(`${gasUrl}?action=${action}&v=${Date.now()}`, {
      method: 'GET',
      headers: {
        'Cache-Control': 'no-cache',
      },
    });

    if (!response.ok) {
      console.error(`Google Apps Script returned ${response.status}`);
      return NextResponse.json([]);
    }

    const data = await response.json();
    return NextResponse.json(data);
  } catch (error) {
    console.error("Server API Fetch Error:", error);
    return NextResponse.json([]);
  }
}

export async function POST(request: Request) {
  const gasUrl = process.env.NEXT_PUBLIC_GAS_URL;
  if (!gasUrl) return NextResponse.json({ result: 'error' }, { status: 500 });

  try {
    const body = await request.json();
    // 구글 시트로 데이터 전송
    await fetch(gasUrl, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    return NextResponse.json({ result: 'success' });
  } catch (error) {
    console.error("Server API Post Error:", error);
    return NextResponse.json({ result: 'error' }, { status: 500 });
  }
}
