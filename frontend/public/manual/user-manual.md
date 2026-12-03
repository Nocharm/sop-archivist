---
title: SOP Archivist 사용 설명서
version: 1.6.50
updated: 2026-12-03
---

# SOP Archivist 사용 설명서

옛 SOP(As-is)가 새 SOP·WI(To-be)의 어느 섹션으로 갔는지 정리해 결과 Excel로 내는 일을 차례로 안내합니다. 화면에 보이는 단추·탭·열 이름은 영어 화면 그대로 **굵게** 적었습니다. 오른쪽 위 **EN** | **KO** 로 화면 말을 바꿔도 자리와 순서는 같습니다.

## 한눈에 보기 {#overview}

SOP Archivist는 "As-is 몇 번 섹션이 To-be 어디로 갔는지"를 적는 작업대입니다. 관련 문서를 Bundle 하나로 묶어 올리면 As-is 문서를 줄로 쪼개 번호 묶음으로 묶고, 사람이 묶음마다 To-be 문서의 섹션을 고른 뒤, 그 결과를 Excel 한 장으로 받습니다.

> [!NOTE]
> **정하는 것은 사람입니다.** 앱은 쪼개고, 후보를 추천하고, 바뀌지 않은 글을 가려 줄 뿐이고 배정은 사람이 저장한 것만 남습니다. 올린 원문의 글자는 어느 단계에서도 바뀌지 않습니다.

### 세 단계 {#flow}

Bundle 안의 단계 띠(왼쪽 레일 또는 위쪽 탭) 순서가 곧 일의 순서입니다. 앞 단계로는 언제든 돌아갈 수 있습니다.

| 순서 | 화면 | 하는 일 |
|---|---|---|
| 1 | **Documents** | As-is 문서와 To-be 문서를 올린다. As-is는 줄로 쪼개 번호 묶음으로 묶이고, To-be는 섹션 나무로 읽힌다 |
| 2 | **Assign** | As-is 번호 묶음마다 To-be 섹션을 고른다. 앱이 후보를 추천한다 |
| 3 | **Export** | 남은 일을 확인하고 결과 Excel을 받는다 |

지금은 Bundle을 만들고 구성원을 정하는 데까지 쓸 수 있습니다. 세 단계의 화면은 차례로 열립니다.

### 출력 언어는 한 세트 {#one-language}

Bundle을 만들 때 출력 언어를 **Korean** 과 **English** 가운데 하나로 고릅니다. 화면과 Excel에는 그 언어 한 세트만 보입니다. 한글·영문이 함께 든 문서를 올려도 고른 언어의 글만 씁니다.

### 검토는 서비스 밖에서 {#no-review}

이 서비스 안에는 검토 요청·승인 단계가 없습니다. 받은 Excel을 평소 쓰는 길(메일·결재)로 돌려 검토합니다.

## Bundle {#bundles}

Bundle은 한 번의 재구성 일입니다. As-is 문서 여럿과 To-be 문서 여럿을 담습니다. 로그인하면 처음 보이는 **Bundles** 화면에 내가 구성원인 Bundle이 최근에 고친 순서로 나옵니다.

### 목록 읽기 {#bundle-list}

| 열 | 뜻 |
|---|---|
| **Title** | Bundle 코드(`BND-0001` 꼴)와 제목. 누르면 그 Bundle이 열린다 |
| **Output** | 만들 때 고른 출력 언어 |
| **Role** | 이 Bundle에서 내 역할(**Owner** · **Editor**) |
| **Documents** | 올린 As-is · To-be 문서 수 |
| **Assigned** | To-be가 정해진 번호 묶음 수 / 전체 번호 묶음 수 |
| **Updated** | 마지막으로 고친 시각 |

오른쪽 위 단추로 목록을 표와 카드로 바꿔 볼 수 있습니다.

### 새 Bundle 만들기 {#new-bundle}

**New bundle** 을 누르면 창이 열립니다. 이 단추는 Bundle을 만드는 권한(`bundle.create`)이 있는 사람에게만 보입니다.

1. **Title** — 이 일을 알아볼 이름을 적습니다(200자까지).
2. **Output language** — **Korean** 과 **English** 가운데 하나를 고릅니다. 기본값이 없어서 고르기 전에는 **Create** 가 꺼져 있습니다.
3. **Bundle justification** — 이 재구성의 사유를 적습니다(2,000자까지, 비워 둘 수 있습니다). 줄마다 따로 적지 않으면 결과 Excel의 모든 줄에 이 사유가 들어갑니다.
4. **Create** 를 누르면 Bundle이 만들어지고 바로 열립니다. 만든 사람이 **Owner** 가 됩니다.

> [!WARNING]
> **출력 언어는 만든 뒤에 바꿀 수 없습니다.** 다른 언어로 내려면 새 Bundle을 만듭니다.

### 제목과 사유 고치기 {#edit-bundle}

Bundle을 열면 위쪽 머리 줄에 코드 · 제목 · 출력 언어 · 내 역할이 보이고, 그 아래에 묶음 사유가 한 줄로 보입니다. **Owner** 는 **Edit bundle** 로 제목과 **Bundle justification** 을 고칩니다. 출력 언어는 그 창에 보이기만 합니다.

다른 사람이 먼저 고친 뒤에 저장하면 저장되지 않고 알림이 뜹니다. 창을 닫았다 다시 열어 새 값을 보고 다시 고칩니다.

### 구성원 {#members}

Bundle은 구성원만 볼 수 있습니다. 구성원이 아닌 사람에게는 그 Bundle이 목록에 없고, 주소로 들어가도 열리지 않습니다.

| 역할 | 할 수 있는 일 |
|---|---|
| **Owner** | Bundle 안의 모든 일 + 제목 · 사유 고치기, 구성원 넣고 빼기, Bundle 지우기 |
| **Editor** | Bundle 안의 일(문서 올리기 · 배정 · Excel 받기) |

머리 줄의 **Members** 를 누르면 구성원 창이 열립니다. **Owner** 는 **Add member** 로 사람을 찾아 역할을 정해 **Add** 로 넣고, 줄의 **Role** 을 바꾸거나 **Remove** 로 뺍니다. 누를 때마다 바로 저장됩니다. **Editor** 는 명단을 보기만 합니다.

- Bundle을 열 수 있는 **Owner** 가 늘 한 명 이상 있어야 합니다. 마지막 **Owner** 는 빼거나 **Editor** 로 바꿀 수 없습니다(퇴직해 **No access** 가 붙은 사람은 세지 않습니다).
- 직원 목록에 없거나 퇴직한 사람은 넣을 수 없습니다. 구성원이 퇴직하면 줄에 **No access** 가 붙습니다.

## 1단계 Documents {#documents}

As-is 문서와 To-be 문서를 올리는 화면입니다. 이 단계의 설명은 화면이 열리는 업데이트에서 채웁니다.

## 2단계 Assign {#assign}

As-is 번호 묶음마다 To-be 섹션을 고르는 화면입니다. 이 단계의 설명은 화면이 열리는 업데이트에서 채웁니다.

## 3단계 Export {#export}

남은 일을 확인하고 결과 Excel을 받는 화면입니다. 이 단계의 설명은 화면이 열리는 업데이트에서 채웁니다.

## 계정, 권한, 관리 {#admin}

오른쪽 위 이름을 누르면 사용자 메뉴가 열립니다. **My account** 에서 내 정보와 받은 권한을 보고, **Layout** 에서 단계 띠의 자리(**Left rail** · **Top tabs**)와 **Theme**(**Light** · **Dark**)을 고릅니다. 관리 권한이 있으면 **Admin** 이 보입니다.

### 권한 {#permissions}

권한은 관리자가 역할이나 개인 · 부서 부여로 줍니다. Bundle 안의 **Owner** · **Editor** 는 권한이 아니라 그 Bundle의 구성원 역할입니다.

| 권한 | 할 수 있는 일 |
|---|---|
| `permission.manage` | 역할과 부여를 고친다(**Admin** › **Access**) |
| `directory.sync` | 직원 동기화를 실행한다(**Directory sync**) |
| `ai.admin` | AI 연결을 시험하고 사용량을 본다(**AI**) |
| `system.view` | 배치 작업 결과를 본다(**Batch jobs**) |
| `bundle.create` | 새 Bundle을 만든다 |
| `bundle.admin` | 구성원이 아니어도 모든 Bundle을 보고 지운다 |
| `reference.manage` | 참조 자료(템플릿 · 아이콘 사전 · 공장/기기 · 사유 목록 · 씨앗)를 관리한다. 그 화면은 차례로 열린다 |

### Admin {#admin-screen}

**Access** 아래에 **Roles**(역할과 그 권한) · **Grants**(누구에게 무엇을 주었는지) · **Audit log**(바꾼 기록)가 있습니다. **Directory sync** · **Batch jobs** · **AI** 는 운영 담당이 봅니다.
