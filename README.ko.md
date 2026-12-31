# OpenCode Desktop용 Agent Monitor

[English](README.md)

Agent Monitor는 OpenCode Desktop(Rune)에서 현재 세션의 하위 에이전트 트리를 살펴보는 읽기 전용 사이드 패널입니다. 중첩된 부모·자식 관계, 실행 상태, 확인 가능한 사용량을 표시합니다. 패널에서 하위 세션을 열어도 루트 세션의 트리를 계속 볼 수 있습니다.

![OpenCode Desktop의 Agent Monitor 패널](assets/screenshots/desktop.png)

설치된 Desktop에서 모의 세션을 렌더링한 화면입니다. [라이트 테마 보기](assets/screenshots/light.png)

## GitHub에서 설치

기존에 로컬 경로로 설치했다면 중복 등록을 피하려고 해당 항목을 먼저 제거하세요.

~~~sh
opencode plugin add github:kimil61/opencode-agent-monitor#v0.1.0-alpha.1
~~~

Desktop에서 읽기 전용 권한을 확인하고 활성화하세요. 세션에서 **Ctrl+Shift+P**를 누르고 **Agent Monitor**를 검색하세요.

## 호환성

`0.1.0-alpha.1`은 실험 단계인 Rune GUI 계약 `1.22`를 대상으로 합니다. Windows용 Desktop 2.7.0의 헤드리스 렌더러에서 13개 시나리오가 통과했습니다. 격리 환경에서 승인 화면까지 확인했습니다. 개발용 패널에서 실제 하위 에이전트의 실행 및 완료 상태도 확인했습니다. 개인 프로필 활성화는 미확인입니다. 자세한 범위는 [검증 기록](docs/verification.md)과 [호환성 메모](docs/compatibility.md)를 참고하세요.

## 프로젝트에 설치

1. 신뢰할 수 있는 소스 사본을 준비합니다. `gui` 폴더 전체를 프로젝트의 `.opencode/agent-monitor/gui`로 복사합니다. 이 폴더 바로 아래에 `plugin.toml`이 있어야 합니다. 이미 사용 중인 경로라면 다른 폴더를 선택하고 설정에 넣는 경로도 바꾸세요. Desktop은 소스 파일을 직접 불러옵니다.
2. 프로젝트의 기존 `opencode.json` 또는 `opencode.jsonc`를 편집합니다. `plugins` 배열에 `"./.opencode/agent-monitor/gui"` 항목만 추가하세요. `plugins` 키가 없다면 기존 설정 객체에 추가하면 됩니다. 설정 파일이 `.opencode` 안에 있다면 `"./agent-monitor/gui"`를 사용하세요. 상대 경로는 해당 설정 파일을 기준으로 계산합니다. 프로젝트에 기존 설정 파일이 없다면 아래 예시로 프로젝트 루트에 `opencode.jsonc`를 만드세요.
3. Desktop 자체 서버에서 프로젝트를 엽니다. 승인 화면에서 플러그인의 소스 경로와 요청 권한을 확인한 뒤 활성화하세요. 활성화한 플러그인은 **Settings → Extensions → Plugins**에서 찾을 수 있습니다. 설정 변경이 아직 반영되지 않았다면 프로젝트를 다시 여세요.

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["./.opencode/agent-monitor/gui"]
}
```

이 알파 버전은 소스로 배포합니다. [OpenCode 플러그인 설정 안내](https://opencode.ai/docs/plugins/)와 [Desktop GUI 플러그인 안내](https://opencode.ai/docs/build/plugins/gui/)를 참고하세요.

## 패널 열기와 사용법

세션을 연 상태에서 명령 팔레트에 **Agent Monitor**를 검색하고 **Agent Monitor 열기 또는 닫기**를 실행하세요. 명령 ID는 `agent-monitor.toggle`입니다. **Settings → Shortcuts**에서 단축키를 지정할 수 있습니다. 제목을 누르면 해당 세션이 열리고 돌아가기 화살표를 누르면 루트로 이동합니다.

슬라이더 버튼에서 검색과 상태 필터를 열 수 있습니다. **최근 작업 결과**는 하위 에이전트별 마지막 결과를 최대 10개까지 표시합니다. **현재 모델별 세션 토큰**은 현재 선택된 모델로 세션을 묶어 집계하며 모델 변경 전 사용량도 포함합니다. **완료 항목 숨기기**만 로컬에 저장합니다.

상태는 호스트의 세션 정보와 서버에 기록된 마지막 실행 결과를 바탕으로 표시합니다. 승인 대기와 입력 대기는 호스트 상태를 따릅니다. 실행 결과가 기록되지 않은 유휴 세션은 **상태 미확인**, 중단 결과는 **취소됨**으로 표시됩니다. 소요 시간은 가장 최근 실행 시작부터 유휴 전환까지의 구간입니다. 요약에는 서버가 집계한 루트 세션의 입력·출력 토큰이 표시됩니다. 비용값이 없거나 0이면 `N/A`로 표시합니다. **새로고침**은 중첩 세션을 더 깊게 조회하며, 한 번에 자식 목록을 최대 64페이지까지 읽습니다.

매니페스트는 추가 권한을 요청하지 않습니다. 패널은 Desktop 호스트를 통해 세션 메타데이터를 읽고 `/api/session/active`, `/api/session/:id`, `/api/session?parentID=…`에 읽기 전용 GET 요청을 보냅니다.

## 비활성화와 제거

**Settings → Extensions → Plugins**에서 **Agent Monitor**를 끄면 패널이 비활성화됩니다. 프로젝트 설치를 제거하려면 `plugins` 배열에서 추가했던 경로 항목만 삭제하고 프로젝트를 다시 여세요. 복사한 폴더를 다른 곳에서 사용하지 않는다면 해당 폴더도 지울 수 있습니다.

## 개발용 실행 옵션

`opencode-desktop`이 `PATH`에 등록되어 있다면 플러그인 소스 폴더에서 아래 명령을 실행할 수 있습니다. 한 번의 실행에만 플러그인을 불러오며 일반 GUI 플러그인 승인 절차를 건너뜁니다. 신뢰할 수 있는 소스에서 개발할 때만 사용하세요.

```sh
opencode-desktop --plugin-dir gui
```

[기여 안내](CONTRIBUTING.md) · [변경 기록](CHANGELOG.md) · [MIT 라이선스](LICENSE)
