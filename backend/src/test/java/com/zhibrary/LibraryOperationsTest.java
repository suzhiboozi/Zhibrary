package com.zhibrary;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.zhibrary.book.*;
import com.zhibrary.borrow.*;
import com.zhibrary.common.Access;
import com.zhibrary.operations.*;
import com.zhibrary.user.*;
import com.zhibrary.waitlist.*;
import java.time.LocalDate;
import java.util.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.*;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties={"spring.datasource.url=jdbc:h2:mem:operations-test;DB_CLOSE_DELAY=-1","spring.jpa.hibernate.ddl-auto=create-drop"})
@AutoConfigureMockMvc
class LibraryOperationsTest {
 @Autowired MockMvc mvc;
 @Autowired ObjectMapper json;
 @Autowired BookRepository books;
 @Autowired UserRepository users;
 @Autowired BorrowRepository loans;
 @Autowired WaitlistRepository queue;
 @Autowired ActivityRepository activity;
 @Autowired PolicyRepository policies;
 MockHttpSession session(User u){var s=new MockHttpSession();s.setAttribute(Access.USER_ID,u.getId());return s;}
 MockHttpSession staff(){return session(users.findByUsername("admin").orElseThrow());}
 User user(){String id=UUID.randomUUID().toString();return users.save(new User("Test","","Reader",id+"@local.test",id,"password",UserRole.USER));}
 Book book(int copies){Book b=new Book("Test book",UUID.randomUUID().toString(),"Author","Fiction",2024,"");b.setNumberOfCopies(copies);return books.save(b);}
 JsonNode postJson(String path,Object payload,MockHttpSession session) throws Exception{return json.readTree(mvc.perform(post(path).session(session).contentType("application/json").content(json.writeValueAsString(payload))).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());}
 JsonNode checkout(User u,Book b) throws Exception{return postJson("/api/admin/checkout",Map.of("isbn",b.getIsbn(),"borrowerId",u.getId().toString()),staff());}
 @BeforeEach void resetPolicy(){policies.deleteAll();}
 @Test void copiesCheckoutIndependentlyAndConditionReturnPreservesOtherLoan() throws Exception {
  Book b=book(2);User first=user(),second=user();long loan=checkout(first,b).get("id").asLong();checkout(second,b);
  postJson("/api/borrow/"+loan+"/return",Map.of("condition","DAMAGED","conditionFee","25.50"),staff());
  Book saved=books.findById(b.getId()).orElseThrow();assertThat(saved.getCopies()).containsExactly(BookStatus.UNDER_MAINTENANCE,BookStatus.BORROWED);assertThat(saved.getAvailableCopies()).isZero();
  assertThat(users.findById(first.getId()).orElseThrow().getOutstandingFine()).isEqualTo(25.50);
  assertThat(loans.findByUserUsernameOrderByBorrowedDateDesc(second.getUsername()).getFirst().getStatus()).isEqualTo(BorrowStatus.ACTIVE);
  postJson("/api/borrow/"+loan+"/return",Map.of("condition","DAMAGED","conditionFee","25.50"),staff());
  assertThat(users.findById(first.getId()).orElseThrow().getOutstandingFine()).isEqualTo(25.50);
 }
 @Test void returnedCopyIsReservedInQueueOrderAndOtherBorrowersCannotTakeIt() throws Exception {
  Book b=book(1);User borrower=user(),next=user(),other=user();long id=checkout(borrower,b).get("id").asLong();
  postJson("/api/borrow/waitlist",Map.of("username",next.getUsername(),"bookId",b.getId().toString()),session(next));
  postJson("/api/borrow/"+id+"/return",Map.of("condition","GOOD"),staff());
  assertThat(queue.findByBookIdAndClaimedFalseOrderByRequestedDateAsc(b.getId()).getFirst().getAssignedUntil()).isEqualTo(LocalDate.now().plusDays(3));
  mvc.perform(post("/api/admin/checkout").session(staff()).contentType("application/json").content(json.writeValueAsString(Map.of("isbn",b.getIsbn(),"borrowerId",other.getId().toString())))).andExpect(status().isBadRequest());
  checkout(next,b);assertThat(queue.findByBookIdAndClaimedFalseOrderByRequestedDateAsc(b.getId())).isEmpty();
 }
 @Test void renewalIsBlockedWhenAnotherReaderIsWaiting() throws Exception {
  Book b=book(1);User u=user(),waiting=user();long id=checkout(u,b).get("id").asLong();
  postJson("/api/borrow/waitlist",Map.of("username",waiting.getUsername(),"bookId",b.getId().toString()),session(waiting));
  mvc.perform(post("/api/admin/loans/"+id+"/renew").session(staff())).andExpect(status().isBadRequest());
  assertThat(loans.findById(id).orElseThrow().getDueDate()).isEqualTo(LocalDate.now().plusDays(7));
 }
 @Test void policiesSetDueDatesAndEnforceBorrowingLimit() throws Exception {
  mvc.perform(put("/api/admin/policies").session(staff()).contentType("application/json").content("{\"maxBooks\":1,\"loanDays\":14}")).andExpect(status().isOk());
  User u=user();Book b=book(1);assertThat(checkout(u,b).get("dueDate").asText()).isEqualTo(LocalDate.now().plusDays(14).toString());
  mvc.perform(post("/api/admin/checkout").session(staff()).contentType("application/json").content(json.writeValueAsString(Map.of("isbn",book(1).getIsbn(),"borrowerId",u.getId().toString())))).andExpect(status().isBadRequest());
 }
 @Test void paymentsAndWaiversPersistBalancesAndAuditRecords() throws Exception {
  User u=user();u.addFine(100);users.save(u);
  postJson("/api/admin/members/"+u.getId()+"/settle",Map.of("amount","40","type","payment","reason","receipt-42"),staff());
  postJson("/api/admin/members/"+u.getId()+"/settle",Map.of("amount","60","type","waiver","reason","Approved hardship waiver"),staff());
  assertThat(users.findById(u.getId()).orElseThrow().getOutstandingFine()).isZero();
  assertThat(activity.findAll()).anyMatch(a->a.getAction().equals("FINE_PAYMENT")&&a.getDetails().contains("receipt-42"));
  mvc.perform(post("/api/admin/members/"+u.getId()+"/settle").session(staff()).contentType("application/json").content("{\"amount\":\"1\",\"reason\":\"excess\"}")).andExpect(status().isBadRequest());
 }
 @Test void suspendedMembersCannotBorrowAndMemberCannotUseStaffEndpoints() throws Exception {
  User u=user();Book b=book(1);
  mvc.perform(patch("/api/admin/members/"+u.getId()+"/status").session(staff()).contentType("application/json").content("{\"suspended\":true}")).andExpect(status().isOk());
  mvc.perform(post("/api/borrow").session(session(u)).contentType("application/json").content(json.writeValueAsString(Map.of("username",u.getUsername(),"bookId",b.getId().toString())))).andExpect(status().isBadRequest());
  for(String path:List.of("/api/admin/activity","/api/admin/loans","/api/admin/reservations"))mvc.perform(get(path).session(session(u))).andExpect(status().isForbidden());
 }
 @Test void editingSerializedBookPreservesCopyInventory() throws Exception {
  Book b=book(3);ObjectNode input=(ObjectNode)json.valueToTree(b);input.put("description","Updated description");input.put("title","New title");input.put("numberOfCopies",4);
  mvc.perform(put("/api/books/"+b.getId()).session(staff()).contentType("application/json").content(json.writeValueAsString(input))).andExpect(status().isOk()).andExpect(jsonPath("$.numberOfCopies").value(4)).andExpect(jsonPath("$.description").value("Updated description"));
 }
 @Test void lostReturnCanChargeReplacementFeeAndCannotBeBorrowed() throws Exception {
  Book b=book(1);User u=user();long id=checkout(u,b).get("id").asLong();
  postJson("/api/borrow/"+id+"/return",Map.of("condition","LOST","conditionFee","350"),staff());
  assertThat(books.findById(b.getId()).orElseThrow().getCopies()).containsExactly(BookStatus.LOST);
  assertThat(users.findById(u.getId()).orElseThrow().getOutstandingFine()).isEqualTo(350);
 }
 @Test void invalidPoliciesAndUpcomingCheckoutAreRejected() throws Exception {
  mvc.perform(put("/api/admin/policies").session(staff()).contentType("application/json").content("{\"maxBooks\":0,\"loanDays\":14}")).andExpect(status().isBadRequest());
  Book b=book(1);b.setExpectedDate(LocalDate.now().plusDays(1));books.save(b);
  mvc.perform(post("/api/admin/checkout").session(staff()).contentType("application/json").content(json.writeValueAsString(Map.of("isbn",b.getIsbn(),"borrowerId",user().getId().toString())))).andExpect(status().isBadRequest());
 }

 @Test void policyAndFineRateSaveAtomically() throws Exception {
  mvc.perform(put("/api/admin/policies").session(staff()).contentType("application/json").content("{\"maxBooks\":9,\"loanDays\":30,\"dailyRate\":-1}")).andExpect(status().isBadRequest());
  mvc.perform(get("/api/policies")).andExpect(jsonPath("$.maxBooks").value(3)).andExpect(jsonPath("$.loanDays").value(7));
  mvc.perform(put("/api/admin/policies").session(staff()).contentType("application/json").content("{\"maxBooks\":4,\"loanDays\":14,\"dailyRate\":2.50}")).andExpect(status().isOk());
  mvc.perform(get("/api/admin/fines/policy").session(staff())).andExpect(jsonPath("$.dailyRate").value(2.5));
 }
 @Test void malformedInputsReturnClientErrorsInsteadOfServerErrors() throws Exception {
  User u=user();Book b=book(1);long id=checkout(u,b).get("id").asLong();
  for(String body:List.of("{}","{\"borrowerId\":null}","{\"borrowerId\":\"abc\",\"isbn\":\"123\"}"))mvc.perform(post("/api/admin/checkout").session(staff()).contentType("application/json").content(body)).andExpect(status().isBadRequest());
  for(String body:List.of("{\"condition\":null}","{\"conditionFee\":null}","{\"conditionFee\":\"invalid\"}"))mvc.perform(post("/api/borrow/"+id+"/return").session(staff()).contentType("application/json").content(body)).andExpect(status().isBadRequest());
  mvc.perform(post("/api/admin/members/"+u.getId()+"/settle").session(staff()).contentType("application/json").content("{}")).andExpect(status().isBadRequest());
  mvc.perform(put("/api/admin/policies").session(staff()).contentType("application/json").content("{\"maxBooks\":null,\"loanDays\":7}")).andExpect(status().isBadRequest());
  mvc.perform(patch("/api/admin/members/"+u.getId()+"/status").session(staff()).contentType("application/json").content("{}")).andExpect(status().isBadRequest());
  mvc.perform(patch("/api/admin/books/"+b.getId()+"/copies/0").session(staff()).contentType("application/json").content("{}")).andExpect(status().isBadRequest());
  assertThat(loans.findById(id).orElseThrow().getStatus()).isEqualTo(BorrowStatus.ACTIVE);
 }
 @Test void retryingAPaymentCannotDeductTheBalanceTwice() throws Exception {
  User u=user();u.addFine(100);users.save(u);String key=UUID.randomUUID().toString();
  var payload=Map.of("amount","25","type","payment","reason","retry test","requestId",key);
  for(int i=0;i<2;i++)postJson("/api/admin/members/"+u.getId()+"/settle",payload,staff());
  assertThat(users.findById(u.getId()).orElseThrow().getOutstandingFine()).isEqualTo(75);
  mvc.perform(post("/api/admin/members/"+u.getId()+"/settle").session(staff()).contentType("application/json").content(json.writeValueAsString(Map.of("amount","30","reason","retry test","requestId",key)))).andExpect(status().isBadRequest());
 }
 @Test void waitingReadersCanJoinBehindAReadyReservation() throws Exception {
  User borrower=user(),next=user(),last=user();Book b=book(1);long id=checkout(borrower,b).get("id").asLong();
  postJson("/api/borrow/waitlist",Map.of("username",next.getUsername(),"bookId",b.getId().toString()),session(next));
  postJson("/api/borrow/"+id+"/return",Map.of("condition","GOOD"),staff());
  postJson("/api/borrow/waitlist",Map.of("username",last.getUsername(),"bookId",b.getId().toString()),session(last));
  mvc.perform(get("/api/books")).andExpect(jsonPath("$[?(@.id == "+b.getId()+")].borrowableCopies").value(org.hamcrest.Matchers.contains(0)));
  assertThat(queue.findByBookIdAndClaimedFalseOrderByRequestedDateAsc(b.getId())).hasSize(2);
 }
 @Test void multiCopyTitleStatusMustBeEditedPerCopy() throws Exception {
  Book b=book(2);
  mvc.perform(patch("/api/books/"+b.getId()+"/status?value=LOST").session(staff())).andExpect(status().isBadRequest());
  mvc.perform(patch("/api/admin/books/"+b.getId()+"/copies/1").session(staff()).contentType("application/json").content("{\"status\":\"LOST\"}")).andExpect(status().isOk());
  assertThat(books.findById(b.getId()).orElseThrow().getCopies()).containsExactly(BookStatus.AVAILABLE,BookStatus.LOST);
 }
 @Test void duplicateCheckoutCannotLendTwoCopiesOfTheSameTitleToOneMember() throws Exception {
  Book b=book(2);User u=user();checkout(u,b);
  mvc.perform(post("/api/admin/checkout").session(staff()).contentType("application/json").content(json.writeValueAsString(Map.of("isbn",b.getIsbn(),"borrowerId",u.getId().toString())))).andExpect(status().isBadRequest());
  assertThat(books.findById(b.getId()).orElseThrow().getAvailableCopies()).isEqualTo(1);
 }
 @Test void cancelledAndExpiredReservationsReleaseTheNextReader() throws Exception {
  User borrower=user(),next=user(),last=user();Book b=book(1);long id=checkout(borrower,b).get("id").asLong();
  postJson("/api/borrow/waitlist",Map.of("username",next.getUsername(),"bookId",b.getId().toString()),session(next));
  postJson("/api/borrow/waitlist",Map.of("username",last.getUsername(),"bookId",b.getId().toString()),session(last));
  postJson("/api/borrow/"+id+"/return",Map.of("condition","GOOD"),staff());
  var entries=queue.findByBookIdAndClaimedFalseOrderByRequestedDateAsc(b.getId());
  postJson("/api/admin/reservations/"+entries.getFirst().getId()+"/cancel",Map.of(),staff());
  var ready=queue.findByBookIdAndClaimedFalseOrderByRequestedDateAsc(b.getId()).getFirst();assertThat(ready.getUser().getId()).isEqualTo(last.getId());assertThat(ready.getAssignedUntil()).isNotNull();
  org.springframework.test.util.ReflectionTestUtils.setField(ready,"assignedUntil",LocalDate.now().minusDays(1));queue.save(ready);
  scheduler.refresh();
  assertThat(queue.findByBookIdAndClaimedFalseOrderByRequestedDateAsc(b.getId())).isEmpty();
 }
 @Autowired ReservationScheduler scheduler;

 @Test void renewalRetriesExtendTheDueDateOnlyOnce() throws Exception {
  User u=user();Book b=book(1);long id=checkout(u,b).get("id").asLong();var body=Map.of("requestId",UUID.randomUUID().toString());
  for(int i=0;i<2;i++)postJson("/api/admin/loans/"+id+"/renew",body,staff());
  assertThat(loans.findById(id).orElseThrow().getDueDate()).isEqualTo(LocalDate.now().plusDays(14));
 }
}
