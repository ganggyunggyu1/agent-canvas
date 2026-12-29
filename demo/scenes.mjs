import { recorder } from './records.mjs'

export const scenes = home => {
  const open = recorder(home)
  const rows = [
    ['photo', '사진 · 수평 보정', 'corners', '네 모서리 선택'],
    ['rewind', '되감기 · 저장'],
    ['b', '달력 · 월 이동', 'month', '다음 달로 이동'],
    ['homes', '지도 · 매물', 'homes', '사진 순서 확인'],
    ['shop', '가게 · 할인', 'market', '정가와 할인가 비교'],
    ['a', '바코드 · 인식', 'scanner', '두 번 읽어도 한 장만'],
    ['titles', '이름표 · 길이'],
    ['c', '주문 · 재고', 'orders', '남은 수량 계산'],
    ['d', '검색 · 순위', 'search', '세 번째 결과 찾기'],
    ['view', '화면 · 확대'],
    ['cart', '장바구니 · 결제', 'cart', '결제 금액 확인'],
    ['e', '예약 · 마감', 'lesson', '신청 마감일 확인'],
  ]
  const jobs = rows.map(([key, title, image, text]) => {
    const job = open(key, title, key.length === 1)
    if (image) {
      job.run(text, true)
      job.image(image, image, true)
    }
    return job
  })
  const [photo, rewind, month, homes, shop, kiosk, titles, orders, search, view, cart, lesson] = jobs
  const helper = open('agent-test', '배속 시험', false, rewind.id)
  helper.run('1배로 재생', true)
  const titleCode = seed => titles.code('core.js', seed)
  const viewCode = seed => view.code('camera.js', seed)
  const replayCode = seed => rewind.code('history.js', seed)
  titleCode(true)
  viewCode(true)
  replayCode(true)

  const events = [
    [1, () => kiosk.run('바코드 읽기')],
    [2, () => titleCode(false)],
    [2.6, () => helper.run()],
    [3, () => photo.image('corners', 'photo')],
    [4, () => cart.run('수량 한 개 추가')],
    [4.5, () => titles.send(rewind)],
    [5, () => helper.run('8배로 재생')],
    [6, () => rewind.send(photo)],
    [7, () => replayCode(false)],
    [7.5, () => helper.run('재생 위치 비교')],
    [8, () => search.done()],
    [8.6, () => helper.run('두 배속 비교')],
    [9, () => photo.run('수평선 맞추기')],
    [9.3, () => helper.run('8배로 재생')],
    [10, () => month.run('오늘로 돌아가기')],
    [11, () => orders.run('재고 한 개 차감')],
    [12, () => helper.run('30배로 재생')],
    [13, () => rewind.send(photo)],
    [14, () => replayCode(false)],
    [15, () => photo.run('보정 전후 비교')],
    [16, () => homes.run('위치와 사진 연결')],
    [17, () => viewCode(false)],
    [18, () => lesson.run('하루 전 알림')],
    [19, () => shop.send(cart)],
    [20, () => cart.run('할인 금액 반영')],
    [21, () => kiosk.done()],
    [22, () => shop.run('할인율 반올림')],
    [23, () => helper.run('1배로 재생')],
    [24, () => search.run('검색 결과 정렬')],
    [25, () => photo.image('corners')],
    [26, () => kiosk.run('다음 카드 대기')],
  ]
  const play = () => {
    for (const [seconds, act] of events) setTimeout(act, seconds * 1000)
  }
  return () => {
    play()
    setInterval(play, 27000)
  }
}
