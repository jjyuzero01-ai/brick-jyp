'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { GAME_CONFIG } from '@/lib/constants';
import confetti from 'canvas-confetti';
import { Play, Pause, RotateCcw, X, User, Award, Clock, Heart } from 'lucide-react';
import { Button } from '@/components/ui/button';

import { saveScoreToGS, getTopScoresFromGS } from '@/lib/googleSheets';

interface Brick {
  x: number;
  y: number;
  status: number;
  color: string;
}

interface TopScore {
  name: string;
  time: string;
}

const GAS_URL = process.env.NEXT_PUBLIC_GAS_URL || '';

const FIXED_DEPT = '수학과';
const FIXED_ID = '202600241';
const FIXED_NAME = '박주영';

export default function BrickGame() {
  // Game State
  const [gameState, setGameState] = useState<'start' | 'countdown' | 'playing' | 'paused' | 'gameover' | 'success'>('start');
  const [userName, setUserName] = useState('');
  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(GAME_CONFIG.INITIAL_LIVES);
  const [time, setTime] = useState(0);
  const [countdown, setCountdown] = useState(3);
  const [topScores, setTopScores] = useState<TopScore[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [redBricksRemoved, setRedBricksRemoved] = useState(0);

  // Refs for game loop
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const requestRef = useRef<number>(0);
  const paddleRef = useRef({ x: 0, width: GAME_CONFIG.PADDLE_WIDTH });
  const keysRef = useRef<{ [key: string]: boolean }>({});
  const ballRef = useRef({ x: 0, y: 0, dx: GAME_CONFIG.BALL_SPEED, dy: -GAME_CONFIG.BALL_SPEED });
  const bricksRef = useRef<Brick[][]>([]);
  const timerRef = useRef<NodeJS.Timeout>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);

  // Procedural Sound Generator (Web Audio API)
  const playCollisionSound = useCallback(() => {
    if (!audioContextRef.current) {
      audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
    }
    const ctx = audioContextRef.current;
    if (ctx.state === 'suspended') ctx.resume();

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(600 + Math.random() * 100, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(10, ctx.currentTime + 0.1);

    gain.gain.setValueAtTime(0.2, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.1);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start();
    osc.stop(ctx.currentTime + 0.1);
  }, []);

  // Background Music Logic
  const toggleMusic = useCallback((play: boolean) => {
    if (!audioRef.current) {
      audioRef.current = new Audio('/Hyper_Speed_Run.mp3');
      audioRef.current.loop = true;
      audioRef.current.volume = 0.3;
    }
    
    if (play) {
      audioRef.current.play().catch(err => console.error("Audio play failed:", err));
    } else {
      audioRef.current.pause();
    }
  }, []);

  useEffect(() => {
    if (gameState === 'playing' || gameState === 'countdown') {
      toggleMusic(true);
    } else {
      toggleMusic(false);
    }
  }, [gameState, toggleMusic]);

  // Initialization
  const initBricks = useCallback(() => {
    const bricks: Brick[][] = [];
    let redCount = 0;
    const totalBricks = GAME_CONFIG.BRICK_ROWS * GAME_CONFIG.BRICK_COLS;
    const targetRedBricks = Math.floor(totalBricks * GAME_CONFIG.RED_BRICK_CHANCE);

    const colors = Object.values(GAME_CONFIG.COLORS);
    
    // Create random bricks
    for (let c = 0; c < GAME_CONFIG.BRICK_COLS; c++) {
      bricks[c] = [];
      for (let r = 0; r < GAME_CONFIG.BRICK_ROWS; r++) {
        let color = colors[Math.floor(Math.random() * colors.length)];
        
        // Ensure ~30% are light red for testing
        if (color === GAME_CONFIG.COLORS.LIGHT_RED) redCount++;
        
        bricks[c][r] = { x: 0, y: 0, status: 1, color };
      }
    }
    
    // If not enough red bricks, force some
    while (redCount < targetRedBricks) {
        const c = Math.floor(Math.random() * GAME_CONFIG.BRICK_COLS);
        const r = Math.floor(Math.random() * GAME_CONFIG.BRICK_ROWS);
        if (bricks[c][r].color !== GAME_CONFIG.COLORS.LIGHT_RED) {
            bricks[c][r].color = GAME_CONFIG.COLORS.LIGHT_RED;
            redCount++;
        }
    }

    bricksRef.current = bricks;
  }, []);

  const startGame = () => {
    if (!userName.trim()) return alert('이름을 입력해주세요!');
    
    // Initialize audio on user interaction
    toggleMusic(true);
    
    initBricks();
    setLives(GAME_CONFIG.INITIAL_LIVES);
    setScore(0);
    setTime(0);
    setRedBricksRemoved(0);
    setGameState('countdown');
    setCountdown(3);
    
    // Setup initial paddle and ball position
    if (canvasRef.current) {
      paddleRef.current.x = (canvasRef.current.width - GAME_CONFIG.PADDLE_WIDTH) / 2;
      ballRef.current = {
        x: canvasRef.current.width / 2,
        y: canvasRef.current.height - 30,
        dx: GAME_CONFIG.BALL_SPEED,
        dy: -GAME_CONFIG.BALL_SPEED
      };
    }
  };

  // Countdown logic
  useEffect(() => {
    if (gameState === 'countdown') {
      if (countdown > 0) {
        const timer = setTimeout(() => setCountdown(countdown - 1), 1000);
        return () => clearTimeout(timer);
      } else {
        setGameState('playing');
      }
    }
  }, [countdown, gameState]);

  // Timer logic
  useEffect(() => {
    if (gameState === 'playing') {
      const interval = setInterval(() => {
        setTime(prev => prev + 1);
      }, 1000);
      return () => clearInterval(interval);
    }
  }, [gameState]);

  // Collision Detection & Game Loop
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Update Paddle Position based on keys
    if (keysRef.current['ArrowRight'] || keysRef.current['Right']) {
      paddleRef.current.x = Math.min(canvas.width - GAME_CONFIG.PADDLE_WIDTH, paddleRef.current.x + GAME_CONFIG.PADDLE_SPEED);
    } else if (keysRef.current['ArrowLeft'] || keysRef.current['Left']) {
      paddleRef.current.x = Math.max(0, paddleRef.current.x - GAME_CONFIG.PADDLE_SPEED);
    }

    // Draw Bricks
    for (let c = 0; c < GAME_CONFIG.BRICK_COLS; c++) {
      for (let r = 0; r < GAME_CONFIG.BRICK_ROWS; r++) {
        if (bricksRef.current[c][r].status === 1) {
          const bX = c * (GAME_CONFIG.BRICK_WIDTH + GAME_CONFIG.BRICK_PADDING) + GAME_CONFIG.BRICK_OFFSET_LEFT;
          const bY = r * (GAME_CONFIG.BRICK_HEIGHT + GAME_CONFIG.BRICK_PADDING) + GAME_CONFIG.BRICK_OFFSET_TOP;
          bricksRef.current[c][r].x = bX;
          bricksRef.current[c][r].y = bY;
          ctx.beginPath();
          ctx.rect(bX, bY, GAME_CONFIG.BRICK_WIDTH, GAME_CONFIG.BRICK_HEIGHT);
          ctx.fillStyle = bricksRef.current[c][r].color;
          ctx.fill();
          // Add subtle border
          ctx.strokeStyle = 'rgba(0,0,0,0.1)';
          ctx.stroke();
          ctx.closePath();
        }
      }
    }

    // Draw Ball
    ctx.beginPath();
    ctx.arc(ballRef.current.x, ballRef.current.y, GAME_CONFIG.BALL_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = '#444';
    ctx.fill();
    ctx.closePath();

    // Draw Paddle
    ctx.beginPath();
    ctx.rect(paddleRef.current.x, canvas.height - GAME_CONFIG.PADDLE_HEIGHT - 10, GAME_CONFIG.PADDLE_WIDTH, GAME_CONFIG.PADDLE_HEIGHT);
    ctx.fillStyle = '#2563eb';
    ctx.fill();
    ctx.closePath();

    // Brick Collision
    for (let c = 0; c < GAME_CONFIG.BRICK_COLS; c++) {
      for (let r = 0; r < GAME_CONFIG.BRICK_ROWS; r++) {
        const b = bricksRef.current[c][r];
        if (b.status === 1) {
          if (
            ballRef.current.x > b.x &&
            ballRef.current.x < b.x + GAME_CONFIG.BRICK_WIDTH &&
            ballRef.current.y > b.y &&
            ballRef.current.y < b.y + GAME_CONFIG.BRICK_HEIGHT
          ) {
            ballRef.current.dy = -ballRef.current.dy;
            b.status = 0;
            setScore(s => s + 1);
            
            // SFX - Procedural
            playCollisionSound();

            // Red brick check
            if (b.color === GAME_CONFIG.COLORS.LIGHT_RED) {
              setRedBricksRemoved(prev => {
                const next = prev + 1;
                if (next >= GAME_CONFIG.REQUIRED_RED_BRICKS) {
                    setGameState('success');
                    confetti({
                        particleCount: 150,
                        spread: 70,
                        origin: { y: 0.6 }
                    });
                }
                return next;
              });
            }
          }
        }
      }
    }

    // Wall Collision
    if (ballRef.current.x + ballRef.current.dx > canvas.width - GAME_CONFIG.BALL_RADIUS || ballRef.current.x + ballRef.current.dx < GAME_CONFIG.BALL_RADIUS) {
      ballRef.current.dx = -ballRef.current.dx;
    }
    if (ballRef.current.y + ballRef.current.dy < GAME_CONFIG.BALL_RADIUS) {
      ballRef.current.dy = -ballRef.current.dy;
    } else if (ballRef.current.y + ballRef.current.dy > canvas.height - GAME_CONFIG.BALL_RADIUS - 10) {
      // Paddle Collision
      if (ballRef.current.x > paddleRef.current.x && ballRef.current.x < paddleRef.current.x + GAME_CONFIG.PADDLE_WIDTH) {
        // Calculate hit position relative to center of paddle (-0.5 to 0.5)
        const hitPoint = (ballRef.current.x - (paddleRef.current.x + GAME_CONFIG.PADDLE_WIDTH / 2)) / (GAME_CONFIG.PADDLE_WIDTH / 2);
        
        // Calculate new direction
        const angle = hitPoint * (Math.PI / 3); // Max 60 degrees
        ballRef.current.dx = Math.sin(angle) * (GAME_CONFIG.BALL_SPEED * 1.5);
        ballRef.current.dy = -Math.cos(angle) * (GAME_CONFIG.BALL_SPEED * 1.5);
      } else {
        // Fall down
        setLives(l => {
          const next = l - 1;
          if (next <= 0) {
            setGameState('gameover');
          } else {
            // Reset position
            ballRef.current = {
              x: canvas.width / 2,
              y: canvas.height - 30,
              dx: GAME_CONFIG.BALL_SPEED,
              dy: -GAME_CONFIG.BALL_SPEED
            };
            paddleRef.current.x = (canvas.width - GAME_CONFIG.PADDLE_WIDTH) / 2;
          }
          return next;
        });
      }
    }

    if (gameState === 'playing') {
      ballRef.current.x += ballRef.current.dx;
      ballRef.current.y += ballRef.current.dy;
      requestRef.current = requestAnimationFrame(draw);
    }
  }, [gameState]);

  useEffect(() => {
    if (gameState === 'playing') {
      requestRef.current = requestAnimationFrame(draw);
    } else {
      cancelAnimationFrame(requestRef.current);
    }
    return () => cancelAnimationFrame(requestRef.current);
  }, [gameState, draw]);

  // Keyboard Controls
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
        keysRef.current[e.key] = true;
    };
    const handleKeyUp = (e: KeyboardEvent) => {
        keysRef.current[e.key] = false;
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, []);

  // Touch Controls
  const handleTouch = (e: React.TouchEvent) => {
    if (gameState !== 'playing') return;
    const touch = e.touches[0];
    const canvas = canvasRef.current;
    if (canvas) {
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / rect.width;
      const x = (touch.clientX - rect.left) * scaleX;
      paddleRef.current.x = Math.max(0, Math.min(canvas.width - GAME_CONFIG.PADDLE_WIDTH, x - GAME_CONFIG.PADDLE_WIDTH / 2));
    }
  };

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const saveScore = async () => {
    if (!GAS_URL || GAS_URL.includes('XXXXX')) return;
    try {
      await saveScoreToGS(GAS_URL, {
        name: userName,
        department: FIXED_DEPT,
        studentId: FIXED_ID,
        time: formatTime(time)
      });
      // 데이터가 시트에 기록될 시간을 조금 주기 위해 0.5초 대기 후 랭킹 갱신
      setTimeout(fetchTopScores, 500);
    } catch (e) {
      console.error("Save score failed", e);
    }
  };

  const fetchTopScores = async () => {
    setIsLoading(true);
    try {
      const scores = await getTopScoresFromGS(GAS_URL);
      setTopScores(Array.isArray(scores) ? scores.slice(0, 3) : []);
    } catch (e) {
      console.error("Fetch scores failed", e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (gameState === 'success') {
      saveScore();
    }
  }, [gameState]);

  useEffect(() => {
    fetchTopScores();
  }, []);

  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-slate-100 p-4 font-sans text-slate-900">
      <div className="w-full max-w-[500px] aspect-[4/5] bg-white rounded-[40px] shadow-2xl overflow-hidden border border-white flex flex-col relative">
        
        {/* HUD - only when playing/paused/countdown */}
        {(gameState === 'playing' || gameState === 'paused' || gameState === 'countdown') && (
          <div className="p-8 bg-white flex items-center justify-between text-[10px] font-bold text-slate-400 tracking-wider">
            <div className="flex flex-col gap-1">
              <span>LIVES</span>
              <div className="flex gap-1">
                {Array.from({ length: 3 }).map((_, i) => (
                  <Heart key={i} className={`w-3 h-3 ${i < lives ? 'text-rose-500 fill-rose-500' : 'text-slate-100'}`} />
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-1 text-center">
              <span>PLAYER</span>
              <span className="text-slate-900 text-[10px] uppercase">{userName || FIXED_NAME}</span>
            </div>
            <div className="flex flex-col gap-1 text-center">
              <span>TIME</span>
              <span className="text-rose-500 text-[10px] font-mono">{formatTime(time)}</span>
            </div>
            <div className="flex flex-col gap-1 text-right">
              <span>TARGET</span>
              <div className="flex items-center gap-1 justify-end">
                <div className="w-2.5 h-2.5 rounded-full border-2 border-emerald-500 flex items-center justify-center">
                    <div className="w-0.5 h-0.5 rounded-full bg-emerald-500" />
                </div>
                <span className="text-emerald-500 text-[10px] font-mono">{redBricksRemoved}/3</span>
              </div>
            </div>
            <div className="flex gap-1 ml-2">
              <button onClick={() => setGameState(gameState === 'playing' ? 'paused' : 'playing')} className="w-8 h-8 rounded-lg bg-slate-50 flex items-center justify-center text-slate-400 hover:text-slate-900 transition-colors">
                {gameState === 'playing' ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
              </button>
              <button onClick={() => setGameState('start')} className="w-8 h-8 rounded-lg bg-rose-50 flex items-center justify-center text-rose-400 hover:text-rose-600 transition-colors">
                <X className="w-4 h-4 stroke-[3px]" />
              </button>
            </div>
          </div>
        )}

        {/* Game Area */}
        <div className="flex-1 relative touch-none">
          <canvas 
            ref={canvasRef} 
            width={700} 
            height={500} 
            className="w-full h-full object-contain"
            onTouchMove={handleTouch}
            onTouchStart={handleTouch}
          />

          {/* Start Screen */}
          {gameState === 'start' && (
            <div className="absolute inset-0 bg-white p-12 flex flex-col items-center justify-center text-center">
              {/* Mascot Box */}
              <div className="mb-8 w-24 h-24 bg-white rounded-3xl shadow-xl shadow-slate-200 flex items-center justify-center p-4">
                <img 
                  src="/mascot.png" 
                  alt="횃불이" 
                  className="w-full h-full object-contain" 
                  onError={(e) => {
                    const img = e.currentTarget;
                    if (img.src.endsWith('.png')) {
                        img.src = "/mascot.jpg";
                    } else if (img.src.endsWith('.jpg')) {
                        img.src = "https://www.inu.ac.kr/sites/inu/images/sub/sub05_04_02_01.png";
                    }
                  }} 
                />
              </div>
              
              <h1 className="text-4xl font-black mb-2 text-blue-600 tracking-tight leading-none">INU BREAKOUT</h1>
              <p className="text-slate-400 text-[13px] font-medium mb-12">부서진 빨간 벽돌 3개를 찾으세요!</p>
              
              <div className="w-full space-y-3 mb-auto">
                <input 
                  type="text" 
                  placeholder="이름을 입력하세요" 
                  className="w-full px-6 py-5 rounded-[20px] bg-slate-100/80 text-slate-600 text-center font-bold outline-none placeholder:text-slate-400/50 focus:ring-2 focus:ring-blue-500/10 transition-all border-none"
                  value={userName}
                  onChange={(e) => setUserName(e.target.value)}
                />
                <Button onClick={startGame} className="w-full py-8 rounded-[20px] bg-blue-600 hover:bg-blue-700 text-white text-lg font-bold shadow-lg shadow-blue-200 flex items-center justify-center gap-2">
                  <Play className="w-5 h-5 fill-current" /> 게임 시작
                </Button>
              </div>

              <div className="mt-8 text-slate-400 text-[10px] font-bold tracking-widest uppercase opacity-60">
                {FIXED_DEPT} {FIXED_ID} {FIXED_NAME}
              </div>
            </div>
          )}

          {/* Countdown */}
          {gameState === 'countdown' && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <span className="text-[120px] font-black text-blue-500/60 drop-shadow-2xl animate-count-down">
                {countdown}
              </span>
            </div>
          )}

          {/* Paused */}
          {gameState === 'paused' && (
            <div className="absolute inset-0 bg-white/60 backdrop-blur-sm flex flex-col items-center justify-center">
              <h2 className="text-3xl font-black mb-8 text-slate-800 tracking-tighter">PAUSED</h2>
              <div className="flex gap-3">
                <Button onClick={() => setGameState('playing')} className="rounded-2xl px-8 py-6 bg-blue-600">
                  계속하기
                </Button>
                <Button variant="outline" onClick={startGame} className="rounded-2xl px-8 py-6 border-2">
                  다시 시작
                </Button>
              </div>
            </div>
          )}

          {/* Game Over */}
          {gameState === 'gameover' && (
            <div className="absolute inset-0 bg-white flex flex-col items-center justify-center p-8">
              <div className="w-20 h-20 bg-rose-50 rounded-full flex items-center justify-center mb-6">
                <X className="w-10 h-10 text-rose-500 stroke-[4px]" />
              </div>
              <h2 className="text-4xl font-black mb-2 text-slate-900 tracking-tighter">MISSION FAILED</h2>
              <p className="text-slate-400 font-medium mb-12">더 노력하세요, {userName || FIXED_NAME}님!</p>
              <Button onClick={() => setGameState('start')} className="w-full max-w-xs py-7 rounded-2xl bg-slate-900 text-lg font-bold">
                재시도
              </Button>
            </div>
          )}

          {/* Success */}
          {gameState === 'success' && (
            <div className="absolute inset-0 bg-white flex flex-col items-center justify-center text-center p-8">
               <div className="mb-6 w-16 h-16 bg-white rounded-2xl shadow-xl shadow-slate-100 flex items-center justify-center p-3 opacity-50 grayscale">
                <img 
                  src="/mascot.png" 
                  alt="횃불이" 
                  className="w-full h-full object-contain" 
                  onError={(e) => {
                    const img = e.currentTarget;
                    if (img.src.endsWith('.png')) {
                        img.src = "/mascot.jpg";
                    } else if (img.src.endsWith('.jpg')) {
                        img.src = "https://www.inu.ac.kr/sites/inu/images/sub/sub05_04_02_01.png";
                    }
                  }} 
                />
              </div>

              <h2 className="text-4xl font-black mb-10 text-slate-900 tracking-tighter">PERFECT CLEAR!</h2>
              
              <div className="w-full max-w-[320px] bg-blue-50/50 rounded-[35px] p-8 mb-8 border border-blue-100/50 relative">
                <span className="text-[10px] font-black text-blue-400 tracking-widest uppercase mb-4 block">Your Performance</span>
                <div className="flex items-center justify-center gap-3 text-4xl font-mono font-bold text-slate-900 mb-6">
                    <Clock className="w-6 h-6 text-blue-500" />
                    {formatTime(time)}
                </div>
                
                <div className="border-t border-blue-100/50 pt-4">
                  <div className="flex justify-between items-center mb-3">
                    <span className="text-[10px] font-black text-blue-400 tracking-widest uppercase">Top 3 Rankings</span>
                    <button onClick={fetchTopScores} className="text-[10px] font-bold text-blue-500 hover:underline">갱신</button>
                  </div>
                  <div className="space-y-2">
                    {isLoading ? (
                      <div className="text-[10px] font-bold text-blue-300 italic py-4 flex flex-col items-center gap-2">
                        <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                        기록을 불러오는 중...
                      </div>
                    ) : topScores.length > 0 ? (
                      topScores.map((s, i) => (
                        <div key={i} className="flex justify-between items-center text-sm font-bold text-slate-700 bg-white/40 px-4 py-2 rounded-xl border border-blue-50 shadow-sm animate-in fade-in slide-in-from-bottom-1 underline-offset-4">
                          <span className="flex items-center gap-2">
                            <span className={`${i === 0 ? 'text-yellow-500' : i === 1 ? 'text-slate-400' : 'text-amber-600'} text-xs`}>{i + 1}위</span>
                            <span className="truncate max-w-[100px]">{s.name}</span>
                          </span>
                          <span className="font-mono text-blue-600">{s.time}</span>
                        </div>
                      ))
                    ) : (
                      <div className="text-[10px] font-bold text-slate-300 py-4 text-center">
                        아직 등록된 기록이 없습니다.
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <Button onClick={() => setGameState('start')} className="w-full max-w-xs py-8 rounded-[20px] bg-blue-600 hover:bg-blue-700 text-white text-lg font-bold shadow-lg shadow-blue-100">
                메인으로 돌아가기
              </Button>
            </div>
          )}
        </div>
      </div>
      
      <style jsx global>{`
        @keyframes count-down {
          0% { transform: scale(0.5); opacity: 0; }
          50% { transform: scale(1.2); opacity: 1; }
          100% { transform: scale(1); opacity: 0; }
        }
        .animate-count-down {
          animation: count-down 1s cubic-bezier(0.4, 0, 0.2, 1) infinite;
        }
      `}</style>
    </div>
  );
}
