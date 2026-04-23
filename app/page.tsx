import BrickGame from '@/components/BrickGame';

export const metadata = {
  title: 'INU 벽돌깨기',
  description: 'Incheon National University Brick Breaker Game',
};

export default function Home() {
  return (
    <main>
      <BrickGame />
    </main>
  );
}
