package com.zhibrary.operations;
import org.springframework.stereotype.Component; import org.springframework.scheduling.annotation.*; import org.springframework.transaction.annotation.Transactional; import com.zhibrary.book.*;
@Component @EnableScheduling public class ReservationScheduler {
 @jakarta.persistence.PersistenceContext private jakarta.persistence.EntityManager em; private final BookRepository books; private final OperationsService service;
 public ReservationScheduler(BookRepository b,OperationsService s){books=b;service=s;}
 @Scheduled(fixedDelay=60000,initialDelay=60000) @Transactional public void refresh(){for(Book b:books.findAll()){Book locked=books.lockById(b.getId()).orElseThrow();em.refresh(locked);service.assign(locked);}}
}