/* Firebase 연결 설정
 *
 * Firebase 콘솔 > 프로젝트 설정 > 내 앱 > 웹 앱에서 보여 주는 firebaseConfig 값을
 * 아래 null 자리에 그대로 붙여 넣으세요. databaseURL 줄이 꼭 들어 있어야 해요.
 *
 * 이 값은 비밀번호가 아니라 "어느 프로젝트인지" 알려 주는 주소라서 공개 저장소에 올려도 돼요.
 * 누가 무엇을 쓸 수 있는지는 database.rules.json 규칙이 지켜요.
 *
 * 붙여 넣은 모습 예:
 * window.ELMU_FIREBASE_CONFIG = {
 *   apiKey: "...",
 *   authDomain: "내-프로젝트.firebaseapp.com",
 *   databaseURL: "https://내-프로젝트-default-rtdb.asia-southeast1.firebasedatabase.app",
 *   projectId: "내-프로젝트",
 *   appId: "..."
 * };
 *
 * null로 두면 미리 보기로 열려요. 미리 보기에서 넣은 예약은 저장되지 않아요.
 */
window.ELMU_FIREBASE_CONFIG = {
  apiKey: "AIzaSyD_ev_jB7wr7taC0kpXRqT60PxpylZm-GU",
  authDomain: "elmu-practice-rooms.firebaseapp.com",
  databaseURL: "https://elmu-practice-rooms-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "elmu-practice-rooms",
  storageBucket: "elmu-practice-rooms.firebasestorage.app",
  messagingSenderId: "321461301522",
  appId: "1:321461301522:web:10cfb1737e5285907543cb"
};
