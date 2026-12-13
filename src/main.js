import Phaser from 'phaser';
import TestScene from './scenes/TestScene.js';

const config = {
  type: Phaser.AUTO,
  parent: 'game',
  width: 540,
  height: 960, // 세로형 폰 화면 기준
  backgroundColor: '#1d1d28',
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  physics: { default: 'arcade', arcade: { gravity: { x: 0, y: 600 } } },
  scene: [TestScene],
};

const game = new Phaser.Game(config);
Object.assign(window, { game });
