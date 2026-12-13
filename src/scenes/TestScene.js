import Phaser from 'phaser';

// 테스트용 화면: 화면을 터치하면 공이 생기고 벽에 튕긴다.
export default class TestScene extends Phaser.Scene {
  constructor() {
    super('test');
  }

  create() {
    const { width, height } = this.scale;

    // 이미지 파일 없이 공 텍스처를 직접 그린다.
    const g = this.make.graphics({ x: 0, y: 0 }, false);
    g.fillStyle(0xffffff, 1).fillCircle(16, 16, 16);
    g.generateTexture('ball', 32, 32);
    g.destroy();

    this.add.text(width / 2, 120, '001game', { fontSize: '56px', color: '#ffffff', fontStyle: 'bold' }).setOrigin(0.5);
    this.add.text(width / 2, 190, '화면을 터치해 보세요', { fontSize: '28px', color: '#a0a0c0' }).setOrigin(0.5);
    this.countText = this.add.text(20, height - 50, '', { fontSize: '22px', color: '#7fdc9b' });

    this.balls = this.physics.add.group({ bounceX: 0.9, bounceY: 0.9, collideWorldBounds: true });
    this.physics.add.collider(this.balls, this.balls);

    this.input.on('pointerdown', (p) => this.spawnBall(p.x, p.y));
    this.spawnBall(width / 2, height / 2);
  }

  spawnBall(x, y) {
    if (this.balls.countActive() >= 40) this.balls.getFirstAlive().destroy();
    const color = Phaser.Display.Color.HSVToRGB(Math.random(), 0.6, 1).color;
    const ball = this.balls.create(x, y, 'ball').setTint(color);
    ball.setCircle(16);
    ball.setVelocity(Phaser.Math.Between(-300, 300), Phaser.Math.Between(-500, -200));
  }

  update() {
    this.countText.setText(`공 ${this.balls.countActive()}개 · ${Math.round(this.game.loop.actualFps)} FPS`);
  }
}
