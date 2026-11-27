package com.zhibrary.operations;
public interface ActivityRepository extends org.springframework.data.jpa.repository.JpaRepository<Activity,Long>{java.util.List<Activity> findTop200ByOrderByIdDesc();}