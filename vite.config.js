import { defineConfig } from 'vite';

// 상대 경로로 빌드해야 GitHub Pages 하위 주소(/001game/)에서도 파일을 찾는다.
export default defineConfig({
  base: './',
});
