# 가락시장 경매 자동 등록 — 운영 연동
- 기존 장부(`delivery.html`, `delivery-app.js`, `delivery-core.js`)의 저장·조회·가격 계산 형식을 유지한다. 신규 자동 기록은 기존 앱에서 파일명 '가락시장 공식 API (자동)'으로 보인다.
- 운영 cutover: 2026-12-30 경매일 이후. 전날 자료를 한국 시간 10:00/10:05에 가져오고, 누락 시 14:00/14:05에 재시도한다. 휴장·무자료는 0원으로 기록하지 않는다. 서울청과·중앙청과만 기존 통합 평균에 포함한다.
- 두 법인의 특등급과 전체 거래 원본을 모두 확인한 경우에만 두 기록 및 최초 백업 두 건을 단일 SQL 트랜잭션으로 추가한다. 기존 키, 삭제 표시, 백업 이력이 하나라도 있으면 전체 자동 등록을 중지한다. 기존 경매자료 및 납품자료는 수정하지 않는다.
- 서버 내부의 `farm_auction_live` 스키마는 외부 역할 접근을 금지하며 RLS를 적용한다. 스케줄러 요청은 10분 만료 일회용 토큰을 해시로 확인한다. 가락시장 인증정보는 각 프로젝트 Vault에만 저장하며 코드에 넣지 않는다.
- 테스트 명령: `node --test auction-live/core.test.mjs`. 실제 12/29 두 법인 데이터를 테스트 프로젝트에 등록·최초 백업·중복 실행 차단 확인. 운영 프로젝트에서 같은 날짜를 validate 모드로 조회해 수집값과 기존 원장 불변 확인.
- 구현 파일: `core.mjs`, `index.ts`, `schema.sql`, `schedule.sql`. schema.sql의 배포 대상별 placeholder를 설정하고, 운영 enabled=false에서 조회 검증 후 schedule.sql을 실행한다.
- 긴급 중지: 운영 DB에서 `update farm_auction_live.settings set enabled=false where singleton;`을 실행한다. 수집 일정은 비활성화 가능하며 기존 원장은 유지한다. 자동 수집 자료도 기존 삭제·복구 및 전체 백업 기능의 대상이다.
- 실패 확인: private schema의 requests(outcome,error_code) 및 import_status(status)를 조회. 실제 운영의 최초 신규 일자 등록은 스케줄 실행 후 확인한다. 
