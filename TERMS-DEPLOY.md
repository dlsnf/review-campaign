# 수락 조건 기록 배포

## 서버 준비

1. 기존 코드와 서버 설정을 백업한다. 단일 서버에서 PHP 웹 프로세스가 같은 decision.lock과 로컬 영속 디스크를 쓰는 구성을 전제로 한다. PHP 웹 실행 환경에 PDO 및 pdo_sqlite가 활성화되어 있는지 확인한다.
2. 웹 루트, 릴리스, 세션 및 캐시 경로 밖에 전용 폴더를 만든다. 예를 들어 PHP 실행 계정과 그룹이 모두 www-data이면 아래 명령을 사용한다.

       sudo install -d -m 0700 -o www-data -g www-data /var/lib/review/terms

3. 기존 서버 설정 파일(기본 /etc/review.env)에 REVIEW_TERMS_DIR=/var/lib/review/terms 한 줄을 추가한다. 기존 설정과 비밀값은 유지한다. 폴더가 없거나 권한이 맞지 않거나 SQLite를 쓸 수 없으면 목록과 결정 저장이 중단된다. 첫 조회 시 시트 ID별 DB와 events 테이블이 생성된다. H·I에 민감한 정보가 있을 수 있으므로 DB와 백업의 접근, 암호화, 보존 기간을 관리한다.
4. 결정 입력을 잠시 중단하고 index.php, css/style.css, js/app.js, js/facts.js, api/decision.php, lib/sheets.php, lib/terms.php를 함께 교체한다. 예제 환경 파일과 테스트는 공개 경로에 올리지 않는다. 필요시 PHP 코드 캐시를 갱신하고 열어 둔 탭을 새로고침한다.
5. 별도 테스트 환경에서 합성 공고로 개별·동시 수락, 재조회, 한 행의 필수 조건 변경, 취소를 확인한다. A–M 구조와 날짜 처리는 그대로이며 결정 쓰기는 M열에 한정된다. 복구 시 입력을 중지하고 코드 세트를 함께 되돌린다. DB는 보존하고 구버전에서 내린 결정을 새 기록과 혼합하지 않는다.

## 기록 해석

- 화면에 전달한 행 key, 캐릭터, H·I의 표시 문자열로 버전을 만든다. 수락 직전 서버에서 다시 읽고 다르면 409를 반환한다. 사용자가 문구를 실제로 읽었는지 증명하지 않는다.
- SQLite에 요청 단위로 pending 행들을 먼저 쓰고 Sheets M열을 쓴 뒤 재조회가 일치하면 confirmed 행들을 추가한다. 시각은 UTC이다. 두 저장소는 하나의 트랜잭션이 아니다. 실패하면 새로고침하고 M열과 마지막 이벤트를 대조한다. pending을 임의로 확정하거나 현재 조건으로 과거 빈 기록을 채우지 않는다.
- 마지막 이벤트가 확인된 수락이고 캐릭터가 같은 고유 key만 비교한다. 기존 수락, 중복, 불확실한 쓰기는 미확인이다. 사이트 밖 M열 편집, key 재사용, 동시 정렬·행 삽입은 추적할 수 없으므로 피한다. 시트 캐시로 변경 표시가 최대 45초 지연될 수 있다.
- H와 I를 따로 비교한다. 새 문구 중 비용·책임·권리·개인정보·필수 조건 관련 표현이 있는 경우에만 해당 행에 비교 보기를 노출한다. 키워드 방식이라 동의어, 부정 표현, 삭제, 같은 문장 안의 다른 수정은 놓치거나 잘못 표시할 수 있다. 자동 재수락이나 결정 변경은 없다.

## 합성 테스트

    php tests/selfcheck.php
    php tests/terms-check.php
    node tests/facts-check.js
    node tests/deadline-ui-check.js
    node tests/terms-mobile.js

마지막 테스트는 Playwright 및 Chromium이 필요하다. 설치된 Chrome은 CHROME_PATH로 지정할 수 있다. 모든 페이지 요청을 로컬 합성 응답으로 처리한다.
