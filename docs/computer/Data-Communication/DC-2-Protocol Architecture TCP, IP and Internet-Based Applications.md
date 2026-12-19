---
tags:
  - computer/Data-Communication
date: 2026-10-08
---
### 프로토콜 구조
1. source에서 직접 경로를 활성화 하거나 destination에 대한 정보를 얻어야함
2. destination이 data를 받을 준비가 되었는지 확인
3. source의 The file transfer application이 destination의 management 프로그램을 보고 파일을 받고 저장할 준비가 되었는지 확인
4. 만약 파일 형식이 다르다면 format translation이 format을 바꿔둠
   
### 프로토콜 아키텍처 기능
	기능을 개별적으로 돌아가는 하위 모듈로 분리

각 모듈은 수직스택으로 배열됨
1. 스택의 layer들은 전체기능의 일부를 수행함
2. 각 스택의 premitive function은 바로 아래 계층에 의존한다
3. next higher layer에게 서비스를 제공한다
4. 한 계층이 변경되더라도 다른 계층의 변화 없이 기존의 기능을 수행해야한다.

### 프로토콜의 특징
결국 protocol은 rule이나 convention의 집합

1. syntax (구문) - data block의 format
2. semantic (의미) - 조정, 오류 처리를 위한 제어 정보
3. timing (타이밍) - 속도 맞춤, 순서화

### 커뮤니케이션 layer
일단 3개만 고려합시다.

1. Applicaion layer - 지원할 내용 만들기
2. Transport layer - 공유하는 매커니즘을 하나의 layer에 모음
3. Network access layer - 컴퓨터와 연결된 네트워크 사이의 데이터 교환

+
Data link
Physical

1. **Application:** 보낼 내용을 만든다. (예: "이 웹페이지 줘")
	TCP / IP 환경 접근 제공
2. **Transport:** 어느 프로그램으로 갈지 포트 번호를 붙인다.
	각 종단점 사이의 데이터 전송 -> 각 끝에서 보내는게 아니라 한쪽에서 반대쪽으로 데이터를 옮긴
3. **Internet:** 어느 컴퓨터로 갈지 IP 주소를 붙인다.
4. **Data link / Physical:** 선이나 전파에 실어 내보낸다.

### TCP/IP 프로토콜
Transmission Control Protocol, Internet protocol

- "TCP/IP 프로토콜"은 보통 **Application, Transport, Internet 계층의 프로토콜 묶음**을 말해요.
- "TCP/IP 아키텍처"나 "TCP/IP 계층 모형"은 **표 전체**를 말해요.
- 이름에 TCP와 IP가 들어간 건, 이 둘이 전체의 핵심이라서 대표로 붙은 거예요.

### Network Access / Data Link 계층
- 종단 시스템(end system)과 그것이 연결된 네트워크 사이의 데이터 교환을 다룬다.
- 관심사:
  - 네트워크 접근, 그리고 같은 네트워크에 연결된 두 종단 시스템 사이에서 네트워크를 가로지르는 데이터 라우팅

### Physical 계층
- 컴퓨터와 네트워크 사이의 물리적 인터페이스를 다룬다.
- 관심사:
  - 전송 매체의 특성
  - 신호의 성질
  - 데이터율(data rate)

### Internet 계층
- Internet 계층(= Network 계층)은 데이터가 **여러 개의 상호 연결된 네트워크를 가로질러** 이동할 수 있게 하는 절차를 구현한다.
- **Internet Protocol (IP)** 을 사용해 라우팅 기능을 제공한다.
- 종단 시스템과 라우터(router)에 구현된다.

### Host-to-Host (Transport) 계층
- 신뢰성 있는 종단 간(end-to-end) 서비스를 제공할 수도 있고, 신뢰성 메커니즘 없이 단순한 종단 간 전달만 할 수도 있다.
- **TCP (Transmission Control Protocol)**: 이 기능을 제공하는 데 가장 흔히 쓰이는 프로토콜

### Application 계층
- 다양한 사용자 애플리케이션을 지원하는 데 필요한 로직을 포함한다.
- 애플리케이션 종류마다, 그 애플리케이션에 특화된 별도의 모듈이 필요하다.

### TCP / IP 주소요건
1. subnetwork에 있는 각 호스트는 unique한 인터넷 주소를 지닌다. (IP)
2. Host안의 각 process는 Host내부에서 unique한 주소를 가진다

- 사용자 데이터(Application byte stream) 앞에 **TCP 헤더**가 붙어 → **TCP segment**
- 거기에 **IP 헤더**가 붙어 → **IP datagram**
- 거기에 **Network 헤더**가 붙어 → **Network-level packet**

### TCP
Transmission Control Protocol
	**Reliable함** 
		받는 쪽이 받았다고 알림을 보냄. 알림을 못 받을 시 다시 보냄
	TCP segment가 기본 단위
	조각마다 번호를 붙여 받는 쪽이 순서대로 맞춤

### UDP
User Datagram Protocol
TCP 대체
	Reliable하지 않음
	전달보장, 순서 보존, 중복방지 보장 X

**공통으로 지니는 점**
	IP에 포트주소 지정 기능을 더함
	checksum포함

___
### Standards and Protocol Layers

Protocol specification 
	PDU (Protocol data unit)(각 layer마다 data 보내는 형식), 허용되는 순서 이런거

Service definition
	어떤 서비스가 제공되는지 기능적으로 설명
	제공 방식은 정하지 X

Addressing
	각 layer들은 바로 위의 layer에 서비스 제공, 
	각 계층이 서비스를 해 줄 때, 위 계층의 누구에게 줄지 가리키는 주소가 필요하다
	가리키는 **번호표**가 필요해요. 그게 SAP

### Primitive, Parameter
위에서 말한 서비스를 제공할 때 지정할 것..

**primitive**
	수행할 기능 지정

**Parameter**
	데이터와 제어 정보를 전달하는데 사용

### Service Primitive 
1. Request
	서비스 쓰는 user가 해주라고 요청 (필요한 정보도 parmeter로 보냄)
2. Indication
	provider가 "상대가 요청했어" 또는 "내가 시작한 일이 있어" 하고 알림
3. Responce
	서비스 받는 user가 처리했다고 보냄

provider가 하는 일은 **전달**까지예요. 그 요청을 받아들일지, 실제로 처리했는지는 **받는 쪽 user만 알아요.** 그래서 user가 직접 답해야 해요.

4. Confirm
	provider가 요청을 마쳤다고 보냄

- REQUEST: user가 "해 줘" 하고 내보내요.
- INDICATION: provider가 "상대가 요청했어" 하고 내보내요.

**Indication** (하위 → 상위): "일 들어왔어요."
**Response** (상위 → 하위): "어 그래, 그렇게 해(수락할게, 처리했어)."

- RESPONSE: user가 "처리했어요" 하고 내보내요.
- CONFIRM: provider가 "요청하신 게 끝났어요" 하고 내보내요.

![[Pasted image 20261008224224.png]]


### TCP 종류
- **SMTP (Simple Mail Transfer Protocol)**: 서로 다른 호스트 간에 메시지를 전달하는 메커니즘을 제공
- **FTP (File Transfer Protocol)**: 사용자 명령에 따라 한 시스템에서 다른 시스템으로 파일을 보내는 데 사용. 텍스트 파일과 바이너리 파일 모두 지원
- **SSH (Secure Shell)**: 안전한 원격 로그온(remote logon) 기능 제공

### multimedia

미디어 - 텍스트, 이미지, 오디오, 비디오
멀티 미디어- 텍스트 