# My Daily (v0.9.8)

버전 표기(`v0.9.8`), `Asia/Seoul` 기준 날짜 처리, IndexedDB + localStorage 이중 로컬 저장, JSON 백업/복원 무결성 검증, GitHub Pages 배포 워크플로우가 반영된 버전입니다.

## 적용 방법
1. 압축 해제 후 기존 `my-daily` 프로젝트 폴더에 덮어쓰거나 필요한 파일을 반영합니다.
2. `npm install` 후 `npm run build`로 타입 체크 및 빌드를 확인합니다.
3. `main` 브랜치에 커밋·푸시하면 `.github/workflows/deploy.yml`을 통해 GitHub Pages에 배포됩니다.
