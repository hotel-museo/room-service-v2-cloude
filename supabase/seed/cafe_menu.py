"""
AMERICANO LOUNGE 룸서비스 메뉴 — 배민 '뮤제오 라운지'(13428153) 2026-12-04 메뉴를 옮김.
포함: 모닝세트 · 브런치 세트 · 샌드위치 & 토스트 · COFFEE · REAL JUICE & ADE
제외(요청): 몽슈슈 롤 케익 · DESSERT&BAKERY · NON COFFEE · TEA · 나폴리피자 · 빙수
제외(판단): '뮤제오 라운지 TOP 5'(다른 그룹 메뉴의 중복, 전부 숨김), 리뷰이벤트 옵션, 피자 세트(숨김·피자 제외)

실행: python3 supabase/seed/cafe_menu.py > supabase/seed/cafe_menu.sql
가격은 배민 '픽업' 가격(정상가). 배민 '숨김' 메뉴는 is_hidden=true 로 넣음.
"""
import json

IMG = 'https://hotel-museo.github.io/room-service-v2-cloude/cafe/menu/'

# 카테고리: 코드, ko, en, ja, zh
CATS = [
    ('MORNING_SET', '모닝세트', 'Morning Set', 'モーニングセット', '早餐套餐'),
    ('BRUNCH_SET', '브런치 세트', 'Brunch Set', 'ブランチセット', '早午餐套餐'),
    ('SANDWICH', '샌드위치 & 토스트', 'Sandwiches & Toast', 'サンドイッチ＆トースト', '三明治和吐司'),
    ('COFFEE', '커피', 'Coffee', 'コーヒー', '咖啡'),
    ('JUICE_ADE', '주스 & 에이드', 'Juice & Ade', 'ジュース＆エード', '果汁和气泡饮'),
]

# (슬러그, 카테고리, ko, en, ja, zh, 가격, 설명 ko, 설명 en, 숨김, 사진 있음)
M = [
    # 모닝세트 (09:00~12:00)
    ('mortadella-morning', 'MORNING_SET', '모르타델라 포카치아 모닝세트', 'Mortadella Focaccia Morning Set', 'モルタデッラ・フォカッチャ モーニングセット', '摩泰台拉佛卡夏早餐套餐', 11600,
     '포카치아+피스타치오+모르타델라+페코리노크림+바질페스토가 들어간 샌드위치와 모닝커피', 'Focaccia sandwich with pistachio, mortadella, pecorino cream and basil pesto, with morning coffee', False, True),
    ('jambon-morning', 'MORNING_SET', '잠봉뵈르 치아바타 모닝세트', 'Jambon-Beurre Ciabatta Morning Set', 'ジャンボンブール・チャバタ モーニングセット', '火腿黄油恰巴塔早餐套餐', 11600,
     '치아바타+잠봉+하바티치즈+루꼴라+버터스프레드가 들어간 샌드위치와 모닝커피', 'Ciabatta sandwich with jambon, havarti, arugula and butter, with morning coffee', False, True),
    ('caprese-morning', 'MORNING_SET', '모짜렐라 토마토 바질 치아바타 모닝세트', 'Mozzarella Tomato Basil Ciabatta Morning Set', 'モッツァレラ・トマト・バジル チャバタ モーニングセット', '马苏里拉番茄罗勒恰巴塔早餐套餐', 11200,
     '모짜렐라+토마토 마리네이드+수제 바질페스토+발사믹소스+치아바타로 만든 건강하고 산뜻한 샌드위치와 모닝커피', 'Fresh ciabatta sandwich with mozzarella, marinated tomato, house basil pesto and balsamic, with morning coffee', False, True),
    ('chicken-morning', 'MORNING_SET', '닭가슴살 당근라페 치아바타 모닝세트', 'Chicken & Carrot Râpée Ciabatta Morning Set', 'チキン＆キャロットラペ チャバタ モーニングセット', '鸡胸肉胡萝卜沙拉恰巴塔早餐套餐', 11600,
     '수비드 닭가슴살+국내산 당근라페+하바티치즈+로메인+루꼴라+치아바타로 만든 고단백 샌드위치와 모닝커피', 'High-protein ciabatta with sous-vide chicken, carrot râpée, havarti, romaine and arugula, with morning coffee', False, True),
    ('appleegg-morning', 'MORNING_SET', '사과 에그마요 샌드위치 모닝세트', 'Apple Egg Mayo Sandwich Morning Set', 'りんごエッグマヨ サンドイッチ モーニングセット', '苹果蛋黄酱三明治早餐套餐', 10800,
     '사과+에그마요+햄+치즈+로메인이 듬뿍 들어간 산뜻하고 담백한 샌드위치와 모닝커피', 'Light sandwich with apple, egg mayo, ham, cheese and romaine, with morning coffee', True, True),
    ('belt-morning', 'MORNING_SET', 'BELT 샌드위치 모닝세트', 'B.E.L.T Sandwich Morning Set', 'B.E.L.T サンドイッチ モーニングセット', 'B.E.L.T三明治早餐套餐', 10800,
     '햄+치즈+계란후라이+로메인+토마토가 들어간 BELT 샌드위치와 모닝커피', 'Sandwich with ham, cheese, fried egg, romaine and tomato, with morning coffee', False, True),
    ('basilham-morning', 'MORNING_SET', '바질 햄치즈 토스트 모닝세트', 'Basil Ham & Cheese Toast Morning Set', 'バジル ハムチーズトースト モーニングセット', '罗勒火腿芝士吐司早餐套餐', 9800,
     '수제 바질페스토와 햄+하바티치즈+체다치즈가 들어간 시그니처 토스트와 모닝커피', 'Signature toast with house basil pesto, ham, havarti and cheddar, with morning coffee', False, True),
    ('kaya-morning', 'MORNING_SET', '카야 버터 토스트 모닝세트', 'Kaya Butter Toast Morning Set', 'カヤバタートースト モーニングセット', '咖椰黄油吐司早餐套餐', 9800,
     '카야잼 버터 토스트와 모닝커피', 'Kaya jam and butter toast with morning coffee', False, True),
    ('scone-morning', 'MORNING_SET', '플레인 스콘 모닝세트', 'Plain Scone Morning Set', 'プレーンスコーン モーニングセット', '原味司康早餐套餐', 7600,
     '리얼 플레인 스콘 + 모닝커피 (딸기잼 또는 버터 중 하나를 요청사항에 적어 주시면 함께 드립니다)', 'Plain scone with morning coffee (note strawberry jam or butter in your request)', False, True),
    ('bagel-plain-morning', 'MORNING_SET', '탕종 플레인 베이글 모닝세트', 'Tangzhong Plain Bagel Morning Set', '湯種プレーンベーグル モーニングセット', '汤种原味贝果早餐套餐', 7600,
     '탕종 플레인 베이글 + 크림치즈 또는 이즈니버터 + 모닝커피', 'Tangzhong plain bagel with cream cheese or Isigny butter, with morning coffee', False, True),
    ('bagel-blueberry-morning', 'MORNING_SET', '탕종 블루베리 베이글 모닝세트', 'Tangzhong Blueberry Bagel Morning Set', '湯種ブルーベリーベーグル モーニングセット', '汤种蓝莓贝果早餐套餐', 8100,
     '탕종 블루베리 베이글 + 크림치즈 또는 이즈니버터 + 모닝커피', 'Tangzhong blueberry bagel with cream cheese or Isigny butter, with morning coffee', False, True),
    ('ciabatta-morning', 'MORNING_SET', '발효 치아바타 모닝세트', 'Fermented Ciabatta Morning Set', '発酵チャバタ モーニングセット', '发酵恰巴塔早餐套餐', 6800,
     '발효 치아바타 + 발사믹 오일 소스 + 모닝커피', 'Fermented ciabatta with balsamic oil, with morning coffee', False, True),
    # 브런치 세트
    ('single-sandwich-set', 'BRUNCH_SET', '싱글 샌드위치 세트 (샌드위치+음료)', 'Single Sandwich Set (Sandwich + Drink)', 'シングルサンドイッチセット（サンド＋ドリンク）', '单人三明治套餐（三明治+饮品）', 12200,
     '잠봉뵈르 / 닭가슴살 당근라페 / 모짜렐라토마토바질 / B.E.L.T / 모르타델라 피스타치오 포카치아 중 택 1 + 음료 택 1', 'Choose 1 sandwich + 1 drink', False, True),
    ('duo-sandwich-set', 'BRUNCH_SET', '듀오 샌드위치 세트 (샌드위치 2 + 음료 2)', 'Duo Sandwich Set (2 Sandwiches + 2 Drinks)', 'デュオサンドイッチセット（サンド2＋ドリンク2）', '双人三明治套餐（三明治2+饮品2）', 23900,
     '2인분 · 샌드위치 2개 + 음료 2잔', 'For 2 · 2 sandwiches + 2 drinks', False, False),
    ('single-toast-set', 'BRUNCH_SET', '싱글 토스트 세트 (토스트+음료)', 'Single Toast Set (Toast + Drink)', 'シングルトーストセット（トースト＋ドリンク）', '单人吐司套餐（吐司+饮品）', 11300,
     '바질 햄치즈 토스트 또는 카야 토스트 택 1 + 음료 택 1', 'Basil ham & cheese or kaya toast + 1 drink', False, True),
    ('duo-toast-set', 'BRUNCH_SET', '듀오 토스트 세트 (토스트 2 + 음료 2)', 'Duo Toast Set (2 Toasts + 2 Drinks)', 'デュオトーストセット（トースト2＋ドリンク2）', '双人吐司套餐（吐司2+饮品2）', 22100,
     '2인분 · 토스트 2개 + 음료 2잔', 'For 2 · 2 toasts + 2 drinks', False, False),
    # 샌드위치 & 토스트
    ('mortadella', 'SANDWICH', '모르타델라 피스타치오 포카치아', 'Mortadella Pistachio Focaccia', 'モルタデッラ・ピスタチオ フォカッチャ', '摩泰台拉开心果佛卡夏', 9000,
     '포카치아+피스타치오+모르타델라+페코리노크림+바질페스토', 'Focaccia with pistachio, mortadella, pecorino cream and basil pesto', False, True),
    ('jambon', 'SANDWICH', '잠봉뵈르 치아바타', 'Jambon-Beurre Ciabatta', 'ジャンボンブール・チャバタ', '火腿黄油恰巴塔', 9000,
     '치아바타+잠봉+하바티치즈+루꼴라+버터 · 사장님 추천', 'Ciabatta with jambon, havarti, arugula and butter · Owner\'s pick', False, True),
    ('caprese', 'SANDWICH', '모짜렐라 토마토 바질 치아바타', 'Mozzarella Tomato Basil Ciabatta', 'モッツァレラ・トマト・バジル チャバタ', '马苏里拉番茄罗勒恰巴塔', 8500,
     '모짜렐라+토마토 마리네이드+수제 바질페스토+발사믹소스+치아바타로 만든 건강하고 산뜻한 샌드위치', 'Mozzarella, marinated tomato, house basil pesto and balsamic on ciabatta', False, True),
    ('appleegg', 'SANDWICH', '사과 에그마요 샌드위치', 'Apple Egg Mayo Sandwich', 'りんごエッグマヨサンドイッチ', '苹果蛋黄酱三明治', 8000,
     '사과+에그마요+햄+치즈+로메인', 'Apple, egg mayo, ham, cheese and romaine', True, True),
    ('belt', 'SANDWICH', 'BELT 샌드위치', 'B.E.L.T Sandwich', 'B.E.L.T サンドイッチ', 'B.E.L.T三明治', 8000,
     '햄+치즈+계란후라이+로메인+토마토', 'Ham, cheese, fried egg, romaine and tomato', False, True),
    ('basilham', 'SANDWICH', '바질페스토 햄치즈 토스트', 'Basil Pesto Ham & Cheese Toast', 'バジルペスト ハムチーズトースト', '罗勒青酱火腿芝士吐司', 7000,
     '식빵+바질페스토+하바티+햄+체다치즈', 'Basil pesto, havarti, ham and cheddar', False, True),
    ('kaya', 'SANDWICH', '카야 버터 토스트', 'Kaya Butter Toast', 'カヤバタートースト', '咖椰黄油吐司', 7000,
     '카야잼과 버터를 바른 토스트', 'Toast with kaya jam and butter', False, True),
    # 커피
    ('aged-latte', 'COFFEE', '숙성라떼', 'Aged Milk Latte', '熟成ラテ', '熟成拿铁', 6500, '숙성 커스텀 밀크+에스프레소 (아이스만 가능)', 'Aged custom milk + espresso (iced only)', False, True),
    ('einspanner-latte', 'COFFEE', '아인슈페너 라떼', 'Einspänner Latte', 'アインシュペナーラテ', '维也纳拿铁', 6500, '아인슈페너크림+우유+에스프레소', 'Einspänner cream + milk + espresso', False, True),
    ('einspanner', 'COFFEE', '아인슈페너', 'Einspänner', 'アインシュペナー', '维也纳咖啡', 6500, '아인슈페너 크림+에스프레소', 'Einspänner cream + espresso', False, True),
    ('salt-latte', 'COFFEE', '소금라떼', 'Salted Cream Latte', '塩ラテ', '海盐拿铁', 6500, '소금크림+우유+커피', 'Salted cream + milk + coffee', False, True),
    ('salt-coffee', 'COFFEE', '소금커피', 'Salted Cream Coffee', '塩コーヒー', '海盐咖啡', 6000, '소금크림+커피', 'Salted cream + coffee', False, True),
    ('espresso', 'COFFEE', '에스프레소', 'Espresso', 'エスプレッソ', '浓缩咖啡', 4000, '1oz', '1oz', False, True),
    ('americano', 'COFFEE', '아메리카노', 'Americano', 'アメリカーノ', '美式咖啡', 5500, '', '', False, True),
    ('vanilla-latte', 'COFFEE', '바닐라빈 라떼', 'Vanilla Bean Latte', 'バニラビーンラテ', '香草拿铁', 6500, '', '', False, True),
    ('latte', 'COFFEE', '카페라떼', 'Caffè Latte', 'カフェラテ', '拿铁', 6000, '', '', False, True),
    ('mocha', 'COFFEE', '카페 모카', 'Caffè Mocha', 'カフェモカ', '摩卡', 6500, '', '', False, True),
    # 주스 & 에이드
    ('peach-juice', 'JUICE_ADE', '복숭아 주스', 'Peach Juice', '桃ジュース', '桃子汁', 8000, '', '', True, True),
    ('kale-apple', 'JUICE_ADE', '케일&사과 주스', 'Kale & Apple Juice', 'ケール＆りんごジュース', '羽衣甘蓝苹果汁', 8000, '', '', False, True),
    ('mango', 'JUICE_ADE', '망고 리얼주스', 'Real Mango Juice', 'マンゴーリアルジュース', '芒果原汁', 7500, '', '', False, True),
    ('strawberry', 'JUICE_ADE', '딸기 주스', 'Strawberry Juice', 'いちごジュース', '草莓汁', 7500, '', '', False, True),
    ('tangerine-juice', 'JUICE_ADE', '제주 감귤 주스', 'Jeju Tangerine Juice', '済州みかんジュース', '济州柑橘汁', 7500, '', '', False, False),
    ('grapefruit-ade', 'JUICE_ADE', '생 자몽 에이드', 'Fresh Grapefruit Ade', '生グレープフルーツエード', '鲜西柚气泡饮', 7500, '', '', False, True),
    ('peach-ade', 'JUICE_ADE', '복숭아 에이드', 'Peach Ade', '桃エード', '桃子气泡饮', 7500, '', '', True, True),
    ('blueberry-ade', 'JUICE_ADE', '블루베리 에이드', 'Blueberry Ade', 'ブルーベリーエード', '蓝莓气泡饮', 7500, '', '', True, True),
    ('lime-mint-ade', 'JUICE_ADE', '라임 애플민트 에이드', 'Lime Apple Mint Ade', 'ライム・アップルミントエード', '青柠苹果薄荷气泡饮', 7500, '', '', True, True),
    ('tangerine-ade', 'JUICE_ADE', '제주 감귤 에이드', 'Jeju Tangerine Ade', '済州みかんエード', '济州柑橘气泡饮', 7500, '', '', False, False),
    ('omija-ade', 'JUICE_ADE', '오미자 에이드', 'Omija Ade', '五味子エード', '五味子气泡饮', 7000, '', '', False, False),
]

MORNING = [m[0] for m in M if m[1] == 'MORNING_SET']
SANDWICHES = ['mortadella', 'jambon', 'caprese', 'appleegg', 'belt']
COFFEE_HOT_ICE = ['americano', 'latte', 'vanilla-latte', 'mocha', 'einspanner-latte', 'einspanner']

def it(ko, en, ja, zh, price=0, hidden=False):
    return (ko, en, ja, zh, price, hidden)

HOTICE = [it('ICE', 'ICE', 'ICE', '冰'), it('HOT', 'HOT', 'HOT', '热')]
SET_DRINKS = [
    it('아메리카노', 'Americano', 'アメリカーノ', '美式咖啡'),
    it('카페라떼', 'Caffè Latte', 'カフェラテ', '拿铁', 500),
    it('바닐라빈 라떼', 'Vanilla Bean Latte', 'バニラビーンラテ', '香草拿铁', 1000),
    it('숙성라떼 (아이스만)', 'Aged Milk Latte (iced only)', '熟成ラテ（アイスのみ）', '熟成拿铁（仅冰）', 1000),
    it('말차라떼', 'Matcha Latte', '抹茶ラテ', '抹茶拿铁', 1000),
    it('케일&사과 주스 (아이스만)', 'Kale & Apple Juice (iced only)', 'ケール＆りんご（アイスのみ）', '羽衣甘蓝苹果汁（仅冰）', 1500),
    it('생 자몽 에이드 (아이스만)', 'Grapefruit Ade (iced only)', 'グレープフルーツエード（アイスのみ）', '西柚气泡饮（仅冰）', 1500),
]
# 추가금 없는 것부터 (필수 옵션은 첫 항목이 미리 골라져 있음)
SANDWICH_PICK = [
    it('BELT 샌드위치', 'B.E.L.T Sandwich', 'B.E.L.T サンドイッチ', 'B.E.L.T三明治'),
    it('모짜렐라 토마토 바질 치아바타', 'Mozzarella Tomato Basil Ciabatta', 'モッツァレラ・トマト・バジル チャバタ', '马苏里拉番茄罗勒恰巴塔', 400),
    it('모르타델라 피스타치오 포카치아', 'Mortadella Pistachio Focaccia', 'モルタデッラ・フォカッチャ', '摩泰台拉佛卡夏', 800),
    it('잠봉뵈르 치아바타', 'Jambon-Beurre Ciabatta', 'ジャンボンブール・チャバタ', '火腿黄油恰巴塔', 800),
    it('닭가슴살 당근라페 치아바타', 'Chicken & Carrot Râpée Ciabatta', 'チキン＆キャロットラペ チャバタ', '鸡胸肉胡萝卜沙拉恰巴塔', 800),
]
TOAST_PICK = [it('카야 버터 토스트', 'Kaya Butter Toast', 'カヤバタートースト', '咖椰黄油吐司'), it('바질페스토 햄치즈 토스트', 'Basil Pesto Ham & Cheese Toast', 'バジルペスト ハムチーズトースト', '罗勒青酱火腿芝士吐司')]
KAYA_OPT = [it('카야 버터 토스트', 'Kaya butter toast', 'カヤバタートースト', '咖椰黄油吐司'), it('카야 버터 치즈 토스트', 'Kaya butter & cheese toast', 'カヤバターチーズトースト', '咖椰黄油芝士吐司', 500), it('반반 (버터+치즈)', 'Half & half (butter + cheese)', 'ハーフ（バター＋チーズ）', '各半（黄油+芝士）')]

# 옵션 그룹: (이름 ko, en, ja, zh, min, max, 항목, 붙일 메뉴)
G = [
    ('모닝커피', 'Morning coffee', 'モーニングコーヒー', '早餐咖啡', 1, 1,
     [it('아메리카노', 'Americano', 'アメリカーノ', '美式咖啡'), it('카페라떼', 'Caffè Latte', 'カフェラテ', '拿铁', 1000), it('에스프레소', 'Espresso', 'エスプレッソ', '浓缩咖啡')], MORNING),
    ('음료 온도', 'Temperature', '温度', '温度', 1, 1, HOTICE, COFFEE_HOT_ICE + MORNING),
    ('스프레드', 'Spread', 'スプレッド', '涂抹酱', 1, 1,
     [it('이즈니버터', 'Isigny butter', 'イズニーバター', '伊思尼黄油'), it('크림치즈', 'Cream cheese', 'クリームチーズ', '奶油奶酪')], ['bagel-plain-morning', 'bagel-blueberry-morning']),
    ('카야 토스트 옵션', 'Kaya toast style', 'カヤトーストの種類', '咖椰吐司选择', 1, 1, KAYA_OPT, ['kaya', 'duo-toast-set']),
    ('샌드위치 선택', 'Choose sandwich', 'サンドイッチを選択', '选择三明治', 1, 1, SANDWICH_PICK, ['single-sandwich-set']),
    ('첫 번째 샌드위치', '1st sandwich', '1つ目のサンドイッチ', '第一份三明治', 1, 1, SANDWICH_PICK, ['duo-sandwich-set']),
    ('두 번째 샌드위치', '2nd sandwich', '2つ目のサンドイッチ', '第二份三明治', 1, 1, SANDWICH_PICK, ['duo-sandwich-set']),
    ('토스트 선택', 'Choose toast', 'トーストを選択', '选择吐司', 1, 1, TOAST_PICK, ['single-toast-set']),
    ('첫 번째 토스트', '1st toast', '1つ目のトースト', '第一份吐司', 1, 1, TOAST_PICK, ['duo-toast-set']),
    ('두 번째 토스트', '2nd toast', '2つ目のトースト', '第二份吐司', 1, 1, TOAST_PICK, ['duo-toast-set']),
    ('세트 음료', 'Set drink', 'セットドリンク', '套餐饮品', 1, 1, SET_DRINKS, ['single-sandwich-set', 'single-toast-set']),
    ('세트 음료 온도', 'Drink temperature', 'ドリンクの温度', '饮品温度', 1, 1, HOTICE, ['single-sandwich-set', 'single-toast-set']),
    ('첫 번째 음료', '1st drink', '1杯目のドリンク', '第一杯饮品', 1, 1, SET_DRINKS, ['duo-sandwich-set', 'duo-toast-set']),
    ('첫 번째 음료 온도', '1st drink temperature', '1杯目の温度', '第一杯温度', 1, 1, HOTICE, ['duo-sandwich-set', 'duo-toast-set']),
    ('두 번째 음료', '2nd drink', '2杯目のドリンク', '第二杯饮品', 1, 1, SET_DRINKS, ['duo-sandwich-set', 'duo-toast-set']),
    ('두 번째 음료 온도', '2nd drink temperature', '2杯目の温度', '第二杯温度', 1, 1, HOTICE, ['duo-sandwich-set', 'duo-toast-set']),
    ('추가', 'Extras', '追加', '加料', 0, 3,
     [it('샷 추가 (1샷)', 'Extra shot (1)', 'ショット追加（1）', '加浓缩（1份）', 1000), it('샷 추가 (2샷)', 'Extra shots (2)', 'ショット追加（2）', '加浓缩（2份）', 2000),
      it('슈가 시럽', 'Sugar syrup', 'シュガーシロップ', '糖浆'), it('바닐라 시럽', 'Vanilla syrup', 'バニラシロップ', '香草糖浆', 500), it('헤이즐넛 시럽', 'Hazelnut syrup', 'ヘーゼルナッツシロップ', '榛子糖浆', 500)],
     ['americano', 'salt-coffee', 'einspanner-latte', 'einspanner']),
    ('추가 (라떼)', 'Extras', '追加', '加料', 0, 3,
     [it('샷 추가 (1샷)', 'Extra shot (1)', 'ショット追加（1）', '加浓缩（1份）', 500), it('샷 추가 (2샷)', 'Extra shots (2)', 'ショット追加（2）', '加浓缩（2份）', 1000),
      it('슈가 시럽', 'Sugar syrup', 'シュガーシロップ', '糖浆'), it('바닐라 시럽', 'Vanilla syrup', 'バニラシロップ', '香草糖浆', 500), it('헤이즐넛 시럽', 'Hazelnut syrup', 'ヘーゼルナッツシロップ', '榛子糖浆', 500),
      it('오트밀크로 변경 (비건)', 'Oat milk (vegan)', 'オーツミルクに変更（ヴィーガン）', '换燕麦奶（纯素）', 500)],
     ['latte', 'vanilla-latte', 'mocha', 'salt-latte']),
    ('솔트크림', 'Salted cream', 'ソルトクリーム', '海盐奶油', 0, 1,
     [it('솔트크림 추가 (따로 담아 드립니다)', 'Extra salted cream (served separately)', 'ソルトクリーム追加（別添え）', '加海盐奶油（另装）', 1000)], ['salt-coffee', 'salt-latte']),
    ('원두 변경', 'Beans', '豆の変更', '更换咖啡豆', 0, 1,
     [it('디카페인 원두', 'Decaf', 'デカフェ', '低因咖啡豆', 500)],
     ['americano', 'latte', 'vanilla-latte', 'mocha', 'salt-coffee', 'salt-latte', 'einspanner', 'aged-latte', 'single-sandwich-set', 'single-toast-set', 'duo-sandwich-set', 'duo-toast-set'] + MORNING),
    ('음료 사이즈', 'Drink size', 'ドリンクサイズ', '饮品杯型', 0, 1,
     [it('L 사이즈로 변경', 'Change to Large', 'Lサイズに変更', '换大杯', 500)],
     ['americano', 'latte', 'vanilla-latte', 'mocha', 'duo-sandwich-set', 'duo-toast-set'] + MORNING),
    ('재료 추가', 'Add ingredients', '具材追加', '加料', 0, 5,
     [it('루꼴라 15g', 'Arugula 15g', 'ルッコラ 15g', '芝麻菜 15g', 2000), it('토마토 40g', 'Tomato 40g', 'トマト 40g', '番茄 40g', 1000), it('로메인 20g', 'Romaine 20g', 'ロメイン 20g', '罗马生菜 20g', 1000),
      it('잠봉 35g', 'Jambon 35g', 'ジャンボン 35g', '火腿 35g', 2000), it('블랙라벨 햄 30g', 'Black Label ham 30g', 'ブラックラベルハム 30g', '黑标火腿 30g', 1500), it('페코리노 크림 15g', 'Pecorino cream 15g', 'ペコリーノクリーム 15g', '佩科里诺奶油 15g', 1500),
      it('하바티 치즈 30g', 'Havarti 30g', 'ハバティチーズ 30g', '哈瓦蒂芝士 30g', 1500), it('체다치즈 20g', 'Cheddar 20g', 'チェダーチーズ 20g', '切达芝士 20g', 1000), it('버터 30g', 'Butter 30g', 'バター 30g', '黄油 30g', 1000)],
     ['single-sandwich-set', 'jambon', 'caprese', 'appleegg', 'belt', 'mortadella',
      'belt-morning', 'jambon-morning', 'kaya-morning', 'chicken-morning', 'caprese-morning', 'appleegg-morning', 'mortadella-morning']),
    ('스프레드 추가', 'Extra spread', 'スプレッド追加', '加涂抹酱', 0, 3,
     [it('이즈니버터', 'Isigny butter', 'イズニーバター', '伊思尼黄油', 1500), it('크림치즈 포션', 'Cream cheese', 'クリームチーズ', '奶油奶酪', 1500), it('딸기잼 포션', 'Strawberry jam', 'いちごジャム', '草莓酱', 1000)],
     MORNING),
]

def q(s):
    return 'null' if s is None or s == '' else "'" + str(s).replace("'", "''") + "'"

slugs = {m[0] for m in M}
for g in G:
    for s in g[7]:
        assert s in slugs, s

out = ['-- AMERICANO LOUNGE 메뉴 (supabase/seed/cafe_menu.py 로 만든 파일, 직접 고치지 말 것)',
       '-- 20261204_cafe_store.sql 적용 후 실행. 같은 이름 카페 메뉴가 이미 있으면 건너뜀.', 'begin;']
out.append('create temp table _m (slug text primary key, id bigint) on commit drop;')
for i, (slug, cat, ko, en, ja, zh, price, dko, den, hidden, has_img) in enumerate(M, 1):
    img = q(IMG + slug + '.jpg') if has_img else 'null'
    out.append(
        f"with ins as (insert into public.menus (store, name, name_en, name_ja, name_zh, description, description_en, price, category, image_url, sort_order, is_available, is_hidden) "
        f"select 'cafe', {q(ko)}, {q(en)}, {q(ja)}, {q(zh)}, {q(dko)}, {q(den)}, {price}, {q(cat)}, {img}, {i}, true, {'true' if hidden else 'false'} "
        f"where not exists (select 1 from public.menus where store = 'cafe' and name = {q(ko)}) returning id) "
        f"insert into _m select {q(slug)}, id from ins;")
    out.append(f"insert into _m select {q(slug)}, id from public.menus where store = 'cafe' and name = {q(ko)} on conflict (slug) do nothing;")
for gi, (ko, en, ja, zh, mn, mx, items, menus) in enumerate(G, 1):
    out.append('do $$ declare gid bigint; begin')
    out.append(f"  if exists (select 1 from public.option_groups where store = 'cafe' and name = {q(ko)}) then return; end if;")
    out.append(f"  insert into public.option_groups (store, name, name_en, name_ja, name_zh, min_select, max_select, sort_order, is_active) values ('cafe', {q(ko)}, {q(en)}, {q(ja)}, {q(zh)}, {mn}, {mx}, {gi}, true) returning id into gid;")
    for ii, (iko, ien, ija, izh, price, hidden) in enumerate(items, 1):
        out.append(f"  insert into public.option_items (group_id, name, name_en, name_ja, name_zh, price, sort_order, is_available) values (gid, {q(iko)}, {q(ien)}, {q(ija)}, {q(izh)}, {price}, {ii}, {'false' if hidden else 'true'});")
    sl = ', '.join(q(s) for s in menus)
    out.append(f"  insert into public.menu_option_groups (menu_id, group_id, sort_order) select id, gid, {gi} from _m where slug in ({sl});")
    out.append('end $$;')

settings = {
    'category_translations_cafe': {c[0]: {'ko': c[1], 'en': c[2], 'ja': c[3], 'zh': c[4]} for c in CATS},
    'category_order_cafe': {'order': [c[0] for c in CATS]},
    # 영업시간은 카페에서 확정 후 관리자 설정에서 바꾸기. 모닝세트는 12:00 마감
    'business_hours_cafe': {'tz': 'Asia/Seoul', 'slots': [['09:00', '20:00']], 'warnMinutes': 30, 'categoryCutoffs': {'MORNING_SET': '12:00'}},
}
for k, v in settings.items():
    out.append(f"insert into public.site_settings (key, settings, updated_at) values ({q(k)}, {q(json.dumps(v, ensure_ascii=False))}::jsonb, now()) on conflict (key) do nothing;")
out.append('commit;')
print('\n'.join(out))
