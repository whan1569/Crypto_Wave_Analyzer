# Crypto Wave Analyzer

**GMT Labs · 가격 파동 기반 수급·포지션·심리·거리 가중 압력 연구 프로토타입**

BTCUSDT 차트에서 원하는 시간 구간을 드래그해 5분 관측치를 재계산합니다. 가격 경로와 OI 증가/감소를 분리하고, 현물과 각 선물 계약의 체결 수급, 롱숏 비율, 펀딩비를 함께 비교합니다. 모든 초기 수치는 실제 공개 시장 데이터이며, 예측 모델 또는 매매 신호가 아닙니다.

## 실행

1. GitHub에서 저장소를 Clone 또는 Download ZIP 합니다.
2. 압축을 풀고 `index.html`을 최신 Chrome/Edge/Firefox 등에서 엽니다. 서버/설치/계정/API 키 없이 동작하도록 구성했습니다. 브라우저에서 gzip DecompressionStream을 지원해야 합니다.
3. 상단 A/B/B1/B2/C는 2026-12-31 상승, 고점 횡보, 급락 예제입니다. 임의의 범위는 차트에 드래그하거나 KST 날짜를 입력하세요.
4. 1H / 4H / 1D / 1W / 1M은 **스냅샷 최신 시각 기준** 조회 및 분석 범위를 변경합니다. 휠 확대/축소, 좌우 이동, 경계 드래그, 선택 확대도 지원합니다.

### 실제 데이터 갱신

초기 내장 데이터의 기준 시각은 **2027-01-02 01:30 KST**입니다. 자동 실시간 스트리밍은 포함하지 않았습니다.

```bash
python scripts/collect.py --days 30
```

Python 3 표준 라이브러리만 사용합니다. Binance 및 Alternative.me 공개 API에 접근할 수 있는 환경에서 실행하세요. 갱신 후 브라우저를 새로고침하거나 생성된 `data/snapshot.json`을 **데이터 가져오기**로 선택합니다. 지역별 API 접근 제한/누락은 오류와 데이터 품질로 표시하며, 없는 데이터는 임의 생성하지 않습니다. 스냅샷은 gzip + base64 JS 조각으로 저장하여 file:// 오프라인 열기를 지원합니다.

## 기능

- 5분 OHLC 캔들 / OI 차트, 전체 30일 조회, 마우스 또는 시간 입력 구간 선택
- 롱/숏 주도 축적·해소 4분면 추정, 누적 경로, 순변화와 산술 잔차
- 가격 직진성, 방향별 누적 이동폭·봉 빈도, 연속 가격/OI 축적·해소 길이
- 현물, USDT-M 무기한·3월물·6월물, COIN-M 무기한·3월물·6월물 분리 비교
- 공격적 매수·매도량/CVD 및 상승·하락·보합 방향 집계, 반응 효율, 방향 불일치 비중
- LS / ACCO / POSIT 롱 비중 변화/최대·최소·평균, 비율 괴리 및 실험용 단순평균 심리 편향
- Alternative.me 일별 Fear & Greed Index, Binance 5분 프리미엄
- 실제 펀딩 정산 이벤트, 정산 평균/누적/최대/최소, 최신 확정값, 시간·OI 가중 참고값, 양·음수 시간 비중 및 지급 규모 추정
- Global/Local Force, 기준 가격/감쇠 계수 변경, 거리별 기여 및 고정 기준가 누적 편향 변화
- 구간 저장 및 비교, JSON 분석 결과 다운로드, 실제 데이터 JSON 가져오기

## 계산 및 해석

| 가격 방향 | OI 증가 | OI 감소 |
|---|---|---|
| 상승 | 롱 주도 축적 추정 | 숏 주도 해소 추정 |
| 하락 | 숏 주도 축적 추정 | 롱 주도 해소 추정 |
| 보합 | 중립 증가 | 중립 감소 |

OI 변화는 동일 계약의 바로 이전 5분 관측치와 비교합니다. 0, 누락 및 비연속 구간은 건너뜁니다. OI 분류 잔차 = (4분면 순변화 + 중립 OI 변화) − 관측 인접 OI 변화량. 구간 전체 끝점과의 차이도 완전한 데이터가 있을 때 검증합니다. CVD = 2 × taker buy volume − total volume. COIN-M OI는 **계약 수**(BTCUSD 100 USD/계약)이며 CVD는 API의 BTC 수량 필드를 사용합니다. COIN-M 분기 OI는 계약 유형 API 특성상 만기 교체 이후 관측만 사용합니다.

- 직진성 = |누적 상승폭 − 누적 하락폭| / (누적 상승폭 + 누적 하락폭).
- 반대 방향 CVD 비중 = 가격과 반대 부호인 5분 CVD 절댓값 합 / 방향 분류 가능한 전체 5분 CVD 절댓값 합. 호가 흡수의 대용 지표이지 실제 흡수량은 아님.
- 방향별 반응 효율 = 공통 가격 누적 이동폭 / 해당 방향 순 CVD 절댓값 × 1000.
- 순축적 편향 = (숏 축적 − 숏 해소) − (롱 축적 − 롱 해소), OI 주도 방향의 **추정치**. 해소는 이전 포지션일 수 있고 실제 잔존량이나 청산 확률이 아님.
- 거리 가중치 = exp(−|변화 발생 BTCUSDT 종가 − 기준가| / 기준가 / (감쇠거리%/100)). 기본 0.5%는 가정값. 거리 OFF는 가중치 1.
- 가격·OI 시간 정렬: OI timestamp t, 바로 이전 5분봉 종가(캔들 시작 t−5분)를 t에 대응. 모든 지표의 기본 방향은 BTCUSDT 공통 종가로 분류; 계약 자체 종가 모드도 제공.
- 확정 펀딩 이벤트는 (시작, 종료]에 포함. 직전 정산값 유지 가정에 기반한 시간/OI 가중 평균은 참고값이며 과거 예상 펀딩비를 복원하지 않음.
- 실제 공포·탐욕 일별 지수는 해당 시각 이전의 가장 최근 공개값 사용. GMT LS 평균은 초기 시각화용이며 독립적인 심리지수나 검증된 예측 점수 아님.

## 검증

```bash
node --test tests/engine.test.js
```

검증 기준: 12월 31일 06:05–10:05 OI +2,849.473 BTC, 10:05–23:40 OI +2,547.002 BTC, 23:40–1월 1일 01:55 OI −4,624.237 BTC. OI 4분면 분류와 CVD, LS, 정산 이벤트, 누락 검증을 포함합니다.

엔진 테스트 4개와 DOM/Canvas 모사 환경의 구간 선택, 계약 전환, 30일 선택, 구간 저장 테스트를 통과했습니다. 개발 환경에 Chromium 실행 파일이 없어 실제 브라우저의 전체 화면·다운로드 및 모바일 렌더링은 아직 검증하지 못했습니다.

## 데이터 출처

- [Binance USDT-M market data](https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/market-data)
- [Binance COIN-M market data](https://developers.binance.com/docs/derivatives/coin-margined-futures/market-data/rest-api)
- [Binance Spot market data](https://developers.binance.com/docs/binance-spot-api-docs/rest-api/market-data-endpoints)
- [Alternative.me Crypto Fear & Greed Index](https://alternative.me/crypto/fear-and-greed-index/) (일별 지수 원출처)

투자 결정 또는 실제 포지션/청산 추적을 위한 확정적 측정기가 아닙니다. 데이터 커버리지 및 모델 가정을 확인하면서 연구 목적으로 사용하세요.
